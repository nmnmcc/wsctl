/** Whoever is on a list of listmonk, which the operator runs on a server of their own. */
import { Failure, Http, MailingList, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Option, Redacted, Schema, Stream, String, Struct } from "effect";
import { HttpClientRequest } from "effect/http";

/** How somebody stands to a list. */
const Subscription = Schema.Struct({
  id: Schema.Int,
  subscription_status: Schema.String,
  subscription_updated_at: Schema.String,
});

/** Whoever is on the blocklist gets no mails at all. */
const Subscriber = Schema.Struct({
  id: Schema.Int,
  email: Schema.String,
  status: Schema.Literals(["enabled", "disabled", "blocklisted"]),
  updated_at: Schema.String,
  attribs: Schema.NullOr(Schema.Record(Schema.String, Schema.Json)),
  lists: Schema.Array(Subscription),
});
type Subscriber = typeof Subscriber.Type;

/** What it answers, always within `data`. */
const List = Schema.Struct({ data: Schema.Struct({ uuid: Schema.String }) });
const Made = Schema.Struct({ data: Schema.Struct({ id: Schema.Int }) });
const One = Schema.Struct({ data: Subscriber });
const Many = Schema.Struct({ data: Schema.Struct({ results: Schema.Array(Subscriber) }) });
const Problem = Schema.Struct({ message: Schema.String });

const pageOf = 500;

/** Under the name of wsctl, so that nothing is lost that the operator has written beside it. */
const attributesOf = Effect.fnUntraced(function* (one: MailingList.Subscriber) {
  const { company, country, customerSince, group, language, lastOrderOn, orders, products } = one;
  const paid = yield* Money.toDecimal(one.paid, one.paid.currency.decimals);
  return {
    company,
    country,
    group,
    language,
    products,
    orders,
    last_order: lastOrderOn,
    customer_since: customerSince,
    paid: Number(paid),
    currency: one.paid.currency.code,
  };
});

const explained = Effect.fnUntraced(function* (answer: Http.Answer) {
  if (answer.status === 401) return yield* Failure.refused("listmonk does not accept the API user or its token.");
  const { message } = yield* Http.json(Problem)(answer).pipe(
    Effect.orElseSucceed(() => ({ message: `The answer has the status ${answer.status}.` })),
  );
  return yield* answer.status === 429 || answer.status >= 500 ? Failure.unreachable(message) : Failure.refused(message);
});

const done = (answer: Http.Answer) => (Http.isSuccess(answer) ? Effect.void : explained(answer));

const read =
  <S extends Schema.Constraint>(schema: S) =>
  (answer: Http.Answer) =>
    Http.isSuccess(answer) ? Http.json(schema)(answer) : explained(answer);

/** listmonk says that it does not know somebody with the status for a wrong request. */
const isUnknown = ({ status }: Http.Answer) => status === 400 || status === 404;

export const listmonk = MailingList.make({
  settings: Schema.Struct({
    address: Setting.Address,
    user: Setting.Line,
    token: Setting.Secret,
    list: Setting.Line.check(Schema.isPattern(/^[1-9]\d{0,9}$/u, { expected: "the number of a list" })),
  }),
  open: ({ address, token, user, ...settings }) =>
    Effect.gen(function* () {
      const list = Number(settings.list);
      const { verifying } = yield* Http.Http;
      const send = (request: HttpClientRequest.HttpClientRequest) =>
        Http.exchange(
          verifying,
          request.pipe(
            HttpClientRequest.prependUrl(`${String.replace(/\/+$/u, "")(address.href)}/api`),
            HttpClientRequest.setHeader("authorization", `token ${user}:${Redacted.value(token)}`),
            HttpClientRequest.acceptJson,
          ),
        );
      const manage = (action: "add" | "remove", reference: string) =>
        send(
          HttpClientRequest.put("/subscribers/lists").pipe(
            HttpClientRequest.bodyJsonUnsafe({
              ids: [Number(reference)],
              action,
              target_list_ids: [list],
              ...(action === "add" && { status: "confirmed" }),
            }),
          ),
        );
      const byReference = (reference: string) =>
        Effect.flatMap(send(HttpClientRequest.get(`/subscribers/${reference}`)), (answer) =>
          isUnknown(answer) ? Effect.succeedNone : Effect.asSome(Effect.map(read(One)(answer), Struct.get("data"))),
        );
      /** It searches for parts of names and addresses. */
      const byEmail = (email: string) =>
        Effect.map(
          Effect.flatMap(
            send(HttpClientRequest.get("/subscribers", { urlParams: { search: email, per_page: pageOf } })),
            read(Many),
          ),
          ({ data }) => Array.findFirst(data.results, (one) => String.toLowerCase(one.email) === email),
        );
      const subscriptionOf = ({ lists }: Subscriber) => Array.findFirst(lists, ({ id }) => id === list);

      return {
        list: Effect.map(
          Effect.flatMap(send(HttpClientRequest.get(`/lists/${list}`)), read(List)),
          ({ data }) => data.uuid,
        ),
        // What is written there of somebody needs no place that is made for it.
        prepare: Effect.void,
        put: Effect.fnUntraced(function* (one, known) {
          const wsctl = yield* attributesOf(one);
          const knownThere = known === null ? Option.none() : yield* byReference(known.reference);
          const there = Option.isSome(knownThere) ? knownThere : yield* byEmail(one.email);
          const { email, name } = one;
          if (Option.isNone(there)) {
            const { data } = yield* Effect.flatMap(
              send(
                HttpClientRequest.post("/subscribers").pipe(
                  HttpClientRequest.bodyJsonUnsafe({
                    email,
                    name,
                    status: "enabled",
                    lists: [list],
                    attribs: { wsctl },
                    preconfirm_subscriptions: true,
                  }),
                ),
              ),
              read(Made),
            );
            return { reference: `${data.id}`, leftAt: null };
          }
          const { attribs, id, lists, status, updated_at: changedAt } = there.value;
          const reference = `${id}`;
          const subscription = subscriptionOf(there.value);
          yield* Effect.flatMap(
            send(
              HttpClientRequest.put(`/subscribers/${reference}`).pipe(
                HttpClientRequest.bodyJsonUnsafe({
                  email,
                  name,
                  status,
                  // Whoever is not named here is taken off, and whoever has left a list stays so.
                  lists: Array.map(lists, Struct.get("id")),
                  attribs: { ...attribs, wsctl },
                }),
              ),
            ),
            done,
          );
          const isOn = Option.isSome(subscription) && subscription.value.subscription_status !== "unsubscribed";
          if (status !== "blocklisted" && isOn) return { reference, leftAt: null };
          if (status !== "blocklisted" && Option.isNone(subscription) && Option.isNone(knownThere)) {
            yield* Effect.flatMap(manage("add", reference), done);
            return { reference, leftAt: null };
          }
          // Whoever is known and not on the list was taken off it, and is put on again as somebody who comes back.
          const since = Option.match(subscription, {
            onNone: () => changedAt,
            onSome: (its) => (isOn ? changedAt : its.subscription_updated_at),
          });
          return { reference, leftAt: Option.getOrNull(DateTime.make(since)) ?? (yield* DateTime.now) };
        }),
        rejoin: Effect.fnUntraced(function* (reference) {
          const there = yield* byReference(reference);
          if (Option.exists(there, ({ status }) => status === "blocklisted")) {
            return yield* Failure.refused("The address is on the blocklist of listmonk.");
          }
          return yield* Effect.flatMap(manage("add", reference), done);
        }),
        leave: (reference) =>
          Effect.flatMap(manage("remove", reference), (answer) => (isUnknown(answer) ? Effect.void : done(answer))),
        forget: (reference) =>
          Effect.flatMap(send(HttpClientRequest.delete(`/subscribers/${reference}`)), (answer) =>
            isUnknown(answer) ? Effect.void : done(answer),
          ),
        // It does not tell since when, so these are all who have ever left the list.
        left: () =>
          Stream.runCollect(
            Stream.paginate(1, (page) =>
              Effect.map(
                Effect.flatMap(
                  send(
                    HttpClientRequest.get("/subscribers", {
                      urlParams: { list_id: list, subscription_status: "unsubscribed", per_page: pageOf, page },
                    }),
                  ),
                  read(Many),
                ),
                ({ data: { results } }) =>
                  [
                    Array.map(results, ({ id }) => `${id}`),
                    results.length < pageOf ? Option.none() : Option.some(page + 1),
                  ] as const,
              ),
            ),
          ),
      };
    }),
});
