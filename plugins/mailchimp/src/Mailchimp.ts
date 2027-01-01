/** Whoever is in an audience of Mailchimp, by version 3.0 of its Marketing API. */
import { Failure, Http, MailingList, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Option, Redacted, Schema, Stream, Struct } from "effect";
import { HttpClientRequest } from "effect/http";

/** What it says of somebody. Who was archived is as good as gone, and `cleaned` is whoever cannot be reached. */
const Member = Schema.Struct({
  /** A hash of the address, by which alone some calls know somebody. The contact ID stays when the address changes. */
  id: Schema.String,
  contact_id: Schema.String,
  status: Schema.String,
  last_changed: Schema.optionalKey(Schema.String),
});

const Audience = Schema.Struct({ id: Schema.String });
const Fields = Schema.Struct({ merge_fields: Schema.Array(Schema.Struct({ tag: Schema.String })) });
const Left = Schema.Struct({ members: Schema.Array(Schema.Struct({ contact_id: Schema.String })) });

/** Why it did not do something. A form that is not in order names each field. */
const Problem = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  detail: Schema.optionalKey(Schema.String),
  errors: Schema.optionalKey(Schema.Array(Schema.Struct({ field: Schema.String, message: Schema.String }))),
});

/** The fields that a list gets for wsctl. Their names are its own, so that nothing is lost that the operator has written there. */
const fields = [
  { tag: "WS_NAME", name: "Name (wsctl)", type: "text" },
  { tag: "WS_COMPANY", name: "Company (wsctl)", type: "text" },
  { tag: "WS_COUNTRY", name: "Country (wsctl)", type: "text" },
  { tag: "WS_GROUP", name: "Customer group (wsctl)", type: "text" },
  { tag: "WS_ORDERS", name: "Orders (wsctl)", type: "number" },
  { tag: "WS_LAST", name: "Last order (wsctl)", type: "date" },
  { tag: "WS_SINCE", name: "Customer since (wsctl)", type: "date" },
  { tag: "WS_PAID", name: "Paid (wsctl)", type: "number" },
  { tag: "WS_CURR", name: "Currency (wsctl)", type: "text" },
] as const;
type Tag = (typeof fields)[number]["tag"];

const valuesOf = (
  one: MailingList.Subscriber,
): Effect.Effect<Readonly<Record<Tag, number | string>>, Failure.ModuleError> =>
  Effect.map(Money.toDecimal(one.paid, one.paid.currency.decimals), (paid) => ({
    WS_NAME: one.name,
    WS_COMPANY: one.company,
    WS_COUNTRY: one.country ?? "",
    WS_GROUP: one.group ?? "",
    WS_ORDERS: one.orders,
    WS_LAST: one.lastOrderOn ?? "",
    WS_SINCE: one.customerSince,
    WS_PAID: Number(paid),
    WS_CURR: one.paid.currency.code,
  }));

/** It writes a language with an underscore, and knows no other scripts of Chinese than by the country. */
const languageOf = (language: string): string =>
  ({ "pt-BR": "pt", "zh-Hans": "zh_CN", "zh-Hant": "zh_TW" })[language] ?? language;

/** It never lists more at once. */
const pageOf = 1000;

/** The products are tags there, of which only those are touched that wsctl has given. */
const tagsFor = (products: ReadonlyArray<string>, before: ReadonlyArray<string>) => [
  ...Array.map(Array.difference(products, before), (name) => ({ name, status: "active" })),
  ...Array.map(Array.difference(before, products), (name) => ({ name, status: "inactive" })),
];

const explained = Effect.fnUntraced(function* (answer: Http.Answer) {
  if (answer.status === 401) return yield* Failure.refused("Mailchimp does not accept the API key.");
  const { detail, errors, title } = yield* Http.json(Problem)(answer).pipe(
    Effect.orElseSucceed((): typeof Problem.Type => ({})),
  );
  const named = Array.map(errors ?? [], ({ field, message }) => `${field}: ${message}`);
  const told = Array.join([detail ?? title ?? `The answer has the status ${answer.status}.`, ...named], " ");
  return yield* answer.status === 429 || answer.status >= 500 ? Failure.unreachable(told) : Failure.refused(told);
});

const done = (answer: Http.Answer) => (Http.isSuccess(answer) ? Effect.void : explained(answer));

/** Whoever is gone there needs nothing done. */
const doneIfThere = (answer: Http.Answer) => (answer.status === 404 ? Effect.void : done(answer));

const read =
  <S extends Schema.Constraint>(schema: S) =>
  (answer: Http.Answer) =>
    Http.isSuccess(answer) ? Http.json(schema)(answer) : explained(answer);

/** Nothing if it does not know them. */
const found = (answer: Http.Answer) =>
  answer.status === 404 ? Effect.succeedNone : Effect.asSome(read(Member)(answer));

/** Whoever comes back after they have left there has to say so there. */
const isKept = Effect.fnUntraced(function* (answer: Http.Answer) {
  if (answer.status !== 400) return false;
  const { title } = yield* Http.json(Problem)(answer).pipe(Effect.orElseSucceed((): typeof Problem.Type => ({})));
  return title === "Member In Compliance State";
});

export const mailchimp = MailingList.make({
  settings: Schema.Struct({ key: Setting.Secret, audience: Setting.Line }),
  open: ({ audience, key }) =>
    Effect.gen(function* () {
      const { verifying } = yield* Http.Http;
      // The end of a key says in which of its data centers the account is.
      const center = /-(?<center>[a-z]{2,3}\d{1,3})$/u.exec(Redacted.value(key))?.groups?.["center"];
      if (center === undefined) {
        return yield* Failure.refused("The API key has to end with the data center of the account, such as -us6.");
      }
      const send = (request: HttpClientRequest.HttpClientRequest) =>
        Http.exchange(
          verifying,
          request.pipe(
            HttpClientRequest.prependUrl(`https://${center}.api.mailchimp.com/3.0`),
            HttpClientRequest.basicAuth("wsctl", key),
            HttpClientRequest.acceptJson,
          ),
        );
      const home = `/lists/${encodeURIComponent(audience)}`;
      const at = (who: string) => `${home}/members/${encodeURIComponent(who)}`;
      const patch = (reference: string, body: Readonly<Record<string, unknown>>) =>
        send(
          HttpClientRequest.patch(at(reference), { urlParams: { skip_merge_validation: true } }).pipe(
            HttpClientRequest.bodyJsonUnsafe(body),
          ),
        );

      /** Puts somebody on the list by their address, unless they have left it. */
      const add = Effect.fnUntraced(function* (email: string, body: Readonly<Record<string, unknown>>) {
        const before = yield* Effect.flatMap(send(HttpClientRequest.get(at(email))), found);
        const isGone = Option.exists(before, ({ status }) => status === "archived");
        const member = yield* Effect.flatMap(
          send(
            HttpClientRequest.put(at(email), { urlParams: { skip_merge_validation: true } }).pipe(
              HttpClientRequest.bodyJsonUnsafe({ ...body, [isGone ? "status" : "status_if_new"]: "subscribed" }),
            ),
          ),
          read(Member),
        );
        // What is written now changes when that was.
        return { ...member, last_changed: Option.getOrUndefined(before)?.last_changed ?? member.last_changed };
      });

      return {
        list: Effect.map(
          Effect.flatMap(send(HttpClientRequest.get(home, { urlParams: { fields: "id" } })), read(Audience)),
          ({ id }) => id,
        ),
        prepare: Effect.gen(function* () {
          const { merge_fields: there } = yield* Effect.flatMap(
            send(
              HttpClientRequest.get(`${home}/merge-fields`, {
                urlParams: { count: pageOf, fields: "merge_fields.tag" },
              }),
            ),
            read(Fields),
          );
          const missing = Array.filter(fields, ({ tag }) => !Array.some(there, (one) => one.tag === tag));
          yield* Effect.forEach(
            missing,
            (field) =>
              Effect.flatMap(
                send(
                  HttpClientRequest.post(`${home}/merge-fields`).pipe(
                    HttpClientRequest.bodyJsonUnsafe({ ...field, public: false }),
                  ),
                ),
                done,
              ),
            { discard: true },
          );
        }),
        put: Effect.fnUntraced(function* (one, known) {
          const body = {
            email_address: one.email,
            language: languageOf(one.language),
            merge_fields: yield* valuesOf(one),
          };
          const changed = known === null ? Option.none() : yield* Effect.flatMap(patch(known.reference, body), found);
          const isThere = Option.exists(changed, ({ status }) => status !== "archived");
          const member = isThere && Option.isSome(changed) ? changed.value : yield* add(one.email, body);
          const tags = tagsFor(one.products, isThere ? (known?.told.products ?? []) : []);
          if (Array.isReadonlyArrayNonEmpty(tags)) {
            yield* Effect.flatMap(
              send(HttpClientRequest.post(`${at(member.id)}/tags`).pipe(HttpClientRequest.bodyJsonUnsafe({ tags }))),
              done,
            );
          }
          if (member.status !== "unsubscribed") return { reference: member.contact_id, leftAt: null };
          const leftAt = Option.getOrNull(Option.flatMap(Option.fromUndefinedOr(member.last_changed), DateTime.make));
          return { reference: member.contact_id, leftAt: leftAt ?? (yield* DateTime.now) };
        }),
        rejoin: Effect.fnUntraced(function* (reference) {
          const answer = yield* patch(reference, { status: "subscribed" });
          return (yield* isKept(answer))
            ? yield* Effect.flatMap(patch(reference, { status: "pending" }), done)
            : yield* done(answer);
        }),
        leave: (reference) => Effect.flatMap(patch(reference, { status: "unsubscribed" }), doneIfThere),
        forget: Effect.fnUntraced(function* (reference) {
          const there = yield* Effect.flatMap(send(HttpClientRequest.get(at(reference))), found);
          if (Option.isNone(there)) return;
          yield* Effect.flatMap(
            send(HttpClientRequest.post(`${at(there.value.id)}/actions/delete-permanent`)),
            doneIfThere,
          );
        }),
        left: (since) =>
          Stream.runCollect(
            Stream.paginate(0, (offset) =>
              Effect.map(
                Effect.flatMap(
                  send(
                    HttpClientRequest.get(`${home}/members`, {
                      urlParams: {
                        status: "unsubscribed",
                        unsubscribed_since: DateTime.formatIso(since),
                        fields: "members.contact_id",
                        count: pageOf,
                        offset,
                      },
                    }),
                  ),
                  read(Left),
                ),
                ({ members }) =>
                  [
                    Array.map(members, Struct.get("contact_id")),
                    members.length < pageOf ? Option.none() : Option.some(offset + pageOf),
                  ] as const,
              ),
            ),
          ),
      };
    }),
});
