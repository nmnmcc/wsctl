/** Whoever is on a list of Brevo, by version 3 of its API. */
import { Failure, Http, MailingList, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Option, Redacted, Schema, Stream, Struct } from "effect";
import { HttpClientRequest } from "effect/http";

const root = "https://api.brevo.com/v3";

/** Whoever unsubscribes from a mail gets no more mails at all, of no list. An account can also have that count for one list. */
const Contact = Schema.Struct({
  id: Schema.Int,
  emailBlacklisted: Schema.Boolean,
  modifiedAt: Schema.String,
  listIds: Schema.Array(Schema.Int),
  listUnsubscribed: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.Int))),
});
type Contact = typeof Contact.Type;

const Account = Schema.Struct({ organization_id: Schema.String });
const Attributes = Schema.Struct({ attributes: Schema.Array(Schema.Struct({ name: Schema.String })) });
const Made = Schema.Struct({ id: Schema.Int });
const Contacts = Schema.Struct({ contacts: Schema.Array(Contact) });
const Problem = Schema.Struct({ message: Schema.String });

/** The attributes that contacts get for wsctl. Their names are its own, so that nothing is lost that the operator has written there. */
const attributes = {
  WS_NAME: "text",
  WS_COMPANY: "text",
  WS_LANGUAGE: "text",
  WS_COUNTRY: "text",
  WS_GROUP: "text",
  WS_PRODUCTS: "text",
  WS_ORDERS: "float",
  WS_LAST_ORDER: "date",
  WS_CUSTOMER_SINCE: "date",
  WS_PAID: "float",
  WS_CURRENCY: "text",
} as const;

const valuesOf = (
  one: MailingList.Subscriber,
): Effect.Effect<Readonly<Record<keyof typeof attributes, number | string>>, Failure.ModuleError> =>
  Effect.map(Money.toDecimal(one.paid, one.paid.currency.decimals), (paid) => ({
    WS_NAME: one.name,
    WS_COMPANY: one.company,
    WS_LANGUAGE: one.language,
    WS_COUNTRY: one.country ?? "",
    WS_GROUP: one.group ?? "",
    WS_PRODUCTS: Array.join(one.products, ", "),
    WS_ORDERS: one.orders,
    WS_LAST_ORDER: one.lastOrderOn ?? "",
    WS_CUSTOMER_SINCE: one.customerSince,
    WS_PAID: Number(paid),
    WS_CURRENCY: one.paid.currency.code,
  }));

const hasLeft =
  (list: number) =>
  ({ emailBlacklisted, listUnsubscribed }: Contact) =>
    emailBlacklisted || Array.contains(listUnsubscribed ?? [], list);

/** It never lists more at once. */
const pageOf = 1000;

const explained = Effect.fnUntraced(function* (answer: Http.Answer) {
  if (answer.status === 401) return yield* Failure.refused("Brevo does not accept the API key.");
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

/** Whoever is gone there needs nothing done. */
const doneIfThere = (answer: Http.Answer) => (answer.status === 404 ? Effect.void : done(answer));

export const brevo = MailingList.make({
  settings: Schema.Struct({
    key: Setting.Secret,
    list: Setting.Line.check(Schema.isPattern(/^[1-9]\d{0,9}$/u, { expected: "the number of a list" })),
  }),
  open: ({ key, ...settings }) =>
    Effect.gen(function* () {
      const list = Number(settings.list);
      const { verifying } = yield* Http.Http;
      const send = (request: HttpClientRequest.HttpClientRequest) =>
        Http.exchange(
          verifying,
          request.pipe(
            HttpClientRequest.prependUrl(root),
            HttpClientRequest.setHeader("api-key", Redacted.value(key)),
            HttpClientRequest.acceptJson,
          ),
        );
      const byId = { urlParams: { identifierType: "contact_id" } };
      const find = (who: string, identifierType: "contact_id" | "email_id") =>
        Effect.flatMap(
          send(HttpClientRequest.get(`/contacts/${encodeURIComponent(who)}`, { urlParams: { identifierType } })),
          (answer) => (answer.status === 404 ? Effect.succeedNone : Effect.asSome(read(Contact)(answer))),
        );
      const change = (reference: string, body: Readonly<Record<string, unknown>>) =>
        send(HttpClientRequest.put(`/contacts/${reference}`, byId).pipe(HttpClientRequest.bodyJsonUnsafe(body)));

      return {
        list: Effect.gen(function* () {
          const { organization_id: account } = yield* Effect.flatMap(
            send(HttpClientRequest.get("/account")),
            read(Account),
          );
          const { id } = yield* Effect.flatMap(send(HttpClientRequest.get(`/contacts/lists/${list}`)), read(Made));
          return `${account}/${id}`;
        }),
        prepare: Effect.gen(function* () {
          const { attributes: there } = yield* Effect.flatMap(
            send(HttpClientRequest.get("/contacts/attributes")),
            read(Attributes),
          );
          yield* Effect.forEach(
            Array.filter(Struct.keys(attributes), (name) => !Array.some(there, (one) => one.name === name)),
            (name) =>
              Effect.flatMap(
                send(
                  HttpClientRequest.post(`/contacts/attributes/normal/${name}`).pipe(
                    HttpClientRequest.bodyJsonUnsafe({ type: attributes[name] }),
                  ),
                ),
                done,
              ),
            { discard: true },
          );
        }),
        put: Effect.fnUntraced(function* (one, known) {
          const values = yield* valuesOf(one);
          const knownThere = known === null ? Option.none() : yield* find(known.reference, "contact_id");
          const there = Option.isSome(knownThere) ? knownThere : yield* find(one.email, "email_id");
          if (Option.isNone(there)) {
            const body = { email: one.email, attributes: values, listIds: [list] };
            const { id } = yield* Effect.flatMap(
              send(HttpClientRequest.post("/contacts").pipe(HttpClientRequest.bodyJsonUnsafe(body))),
              read(Made),
            );
            return { reference: String(id), leftAt: null };
          }
          const contact = there.value;
          const reference = String(contact.id);
          // Whoever is known and not on the list was taken off it, and is put on again as somebody who comes back.
          const isOff = hasLeft(list)(contact) || (Option.isSome(knownThere) && !Array.contains(contact.listIds, list));
          yield* Effect.flatMap(
            change(reference, { attributes: { ...values, EMAIL: one.email }, ...(!isOff && { listIds: [list] }) }),
            done,
          );
          if (!isOff) return { reference, leftAt: null };
          return { reference, leftAt: Option.getOrNull(DateTime.make(contact.modifiedAt)) ?? (yield* DateTime.now) };
        }),
        rejoin: (reference) => Effect.flatMap(change(reference, { emailBlacklisted: false, listIds: [list] }), done),
        // Other lists there are no concern of wsctl.
        leave: (reference) => Effect.flatMap(change(reference, { unlinkListIds: [list] }), doneIfThere),
        forget: (reference) =>
          Effect.flatMap(send(HttpClientRequest.delete(`/contacts/${reference}`, byId)), doneIfThere),
        left: (since) =>
          Stream.runCollect(
            Stream.paginate(0, (offset) =>
              Effect.map(
                Effect.flatMap(
                  send(
                    HttpClientRequest.get("/contacts", {
                      urlParams: { modifiedSince: DateTime.formatIso(since), limit: pageOf, offset },
                    }),
                  ),
                  read(Contacts),
                ),
                ({ contacts }) =>
                  [
                    Array.map(Array.filter(contacts, hasLeft(list)), ({ id }) => String(id)),
                    contacts.length < pageOf ? Option.none() : Option.some(offset + pageOf),
                  ] as const,
              ),
            ),
          ),
      };
    }),
});
