/** Whoever is in a segment of Mautic, which the operator runs on a server of their own. */
import { Failure, Http, MailingList, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Option, pipe, Predicate, Record, Schema, Stream, String, Struct } from "effect";
import { HttpClientRequest } from "effect/http";

/** Its tables hold text where others would have numbers, by the version of PHP. */
const Id = Schema.Union([Schema.String.check(Schema.isPattern(/^\d+$/u)), Schema.Int]);

/** Why somebody gets no mails: they have unsubscribed, their mails came back, or staff there have said so. */
const Reason = { unsubscribed: 1, byHand: 3 } as const;

const Contact = Schema.Struct({
  contact: Schema.Struct({
    id: Id,
    doNotContact: Schema.optionalKey(Schema.Array(Schema.Struct({ reason: Schema.Int, channel: Schema.String }))),
  }),
});
type Contact = (typeof Contact.Type)["contact"];

/** An empty list is written as one, and by some versions one with something in it as an object. */
const Field = Schema.Struct({ alias: Schema.String });
const FieldList = Schema.Struct({ fields: Schema.Union([Schema.Array(Field), Schema.Record(Schema.String, Field)]) });
const Segment = Schema.Struct({ list: Schema.Struct({ id: Id }) });
const Rows = Schema.Struct({
  stats: Schema.Array(Schema.Struct({ lead_id: Id, date_added: Schema.optionalKey(Schema.NullOr(Schema.String)) })),
});
const Problem = Schema.Struct({ errors: Schema.NonEmptyArray(Schema.Struct({ message: Schema.String })) });

/** The fields that contacts get for wsctl. Their names are its own, so that nothing is lost that the operator has written there. */
const fields = {
  wsctl_name: { label: "Name (wsctl)", type: "text" },
  wsctl_company: { label: "Company (wsctl)", type: "text" },
  wsctl_language: { label: "Language (wsctl)", type: "text" },
  wsctl_country: { label: "Country (wsctl)", type: "text" },
  wsctl_group: { label: "Customer group (wsctl)", type: "text" },
  wsctl_orders: { label: "Orders (wsctl)", type: "number" },
  wsctl_last_order: { label: "Last order (wsctl)", type: "date" },
  wsctl_since: { label: "Customer since (wsctl)", type: "date" },
  wsctl_paid: { label: "Paid (wsctl)", type: "number" },
  wsctl_currency: { label: "Currency (wsctl)", type: "text" },
} as const;

const valuesOf = (
  one: MailingList.Subscriber,
): Effect.Effect<Readonly<Record<keyof typeof fields, number | string | null>>, Failure.ModuleError> =>
  Effect.map(Money.toDecimal(one.paid, one.paid.currency.decimals), (paid) => ({
    wsctl_name: one.name,
    wsctl_company: one.company,
    wsctl_language: one.language,
    wsctl_country: one.country,
    wsctl_group: one.group,
    wsctl_orders: one.orders,
    wsctl_last_order: one.lastOrderOn,
    wsctl_since: one.customerSince,
    wsctl_paid: Number(paid),
    wsctl_currency: one.paid.currency.code,
  }));

const pageOf = 500;

const explained = Effect.fnUntraced(function* (answer: Http.Answer) {
  if (answer.status === 401) {
    return yield* Failure.refused("Mautic does not accept the user or the password, or basic authentication is off.");
  }
  const { errors } = yield* Http.json(Problem)(answer).pipe(
    Effect.orElseSucceed(() => ({ errors: [{ message: `The answer has the status ${answer.status}.` }] as const })),
  );
  const [{ message }] = errors;
  return yield* answer.status === 429 || answer.status >= 500 ? Failure.unreachable(message) : Failure.refused(message);
});

const done = (answer: Http.Answer) => (Http.isSuccess(answer) ? Effect.void : explained(answer));

const read =
  <S extends Schema.Constraint>(schema: S) =>
  (answer: Http.Answer) =>
    Http.isSuccess(answer) ? Http.json(schema)(answer) : explained(answer);

/** Whoever is gone there needs nothing done. */
const doneIfThere = (answer: Http.Answer) => (answer.status === 404 ? Effect.void : done(answer));

/** What a column of a table is to be like. */
interface Condition {
  readonly col: string;
  readonly expr: "eq" | "gte";
  readonly val: string;
}
const is = (col: string, val: string): Condition => ({ col, expr: "eq", val });

/** It writes a moment without its zone, which is always UTC. */
const written = (moment: DateTime.Utc): string =>
  pipe(DateTime.formatIso(moment), String.slice(0, 19), String.replace("T", " "));
const readMoment = (text: string) => DateTime.make(`${String.replace(" ", "T")(text)}Z`);

export const mautic = MailingList.make({
  settings: Schema.Struct({
    address: Setting.Address,
    user: Setting.Line,
    password: Setting.Secret,
    segment: Setting.Line.check(Schema.isPattern(/^[1-9]\d{0,9}$/u, { expected: "the number of a segment" })),
  }),
  open: ({ address, password, segment, user }) =>
    Effect.gen(function* () {
      const { verifying } = yield* Http.Http;
      const root = String.replace(/\/+$/u, "")(address.href);
      const send = (request: HttpClientRequest.HttpClientRequest) =>
        Http.exchange(
          verifying,
          request.pipe(
            HttpClientRequest.prependUrl(`${root}/api`),
            HttpClientRequest.basicAuth(user, password),
            HttpClientRequest.acceptJson,
          ),
        );
      const inSegment = (action: "add" | "remove", reference: string) =>
        send(HttpClientRequest.post(`/segments/${segment}/contact/${reference}/${action}`));

      /** The rows of one of its tables, which say more than its contacts do. */
      const rowsOf = (table: string, ...where: ReadonlyArray<Condition>) =>
        Stream.runCollect(
          Stream.paginate(0, (start) =>
            Effect.map(
              Effect.flatMap(
                send(
                  HttpClientRequest.get(`/stats/${table}`, {
                    urlParams: {
                      start,
                      limit: pageOf,
                      where: Record.fromEntries(Array.map(where, (one, index) => [`${index}`, one])),
                    },
                  }),
                ),
                read(Rows),
              ),
              ({ stats }) => [stats, stats.length < pageOf ? Option.none() : Option.some(start + pageOf)] as const,
            ),
          ),
        );
      const reasons = Array.map([Reason.unsubscribed, Reason.byHand], (reason) => `${reason}`);
      /** Whoever gets no mails any more, by each of the reasons that count. */
      const unsubscribed = (which: Condition) =>
        Effect.map(
          Effect.forEach(reasons, (reason) =>
            rowsOf("lead_donotcontact", is("channel", "email"), is("reason", reason), which),
          ),
          Array.flatten,
        );
      /** Whoever was taken out of the segment, or has left it on the page with their preferences. */
      const takenOut = (...which: ReadonlyArray<Condition>) =>
        rowsOf("lead_lists_leads", is("leadlist_id", segment), is("manually_removed", "1"), ...which);
      const isUnsubscribed = ({ doNotContact }: Contact) =>
        Array.some(
          doNotContact ?? [],
          ({ channel, reason }) => channel === "email" && Array.contains(reasons, `${reason}`),
        );

      /** Since when somebody has left, if they have. Of the segment it does not tell when, so that counts as just now. */
      const leftAt = Effect.fnUntraced(function* (contact: Contact) {
        const who = is("lead_id", `${contact.id}`);
        if (Array.isReadonlyArrayNonEmpty(yield* takenOut(who))) return yield* DateTime.now;
        if (!isUnsubscribed(contact)) return null;
        const moments = Array.flatMap(yield* unsubscribed(who), ({ date_added: at }) =>
          Option.toArray(readMoment(at ?? "")),
        );
        return Option.getOrNull(Array.last(Array.sort(moments, DateTime.Order))) ?? (yield* DateTime.now);
      });

      return {
        // A segment is known by a number that every Mautic counts by itself.
        list: Effect.map(
          Effect.flatMap(send(HttpClientRequest.get(`/segments/${segment}`)), read(Segment)),
          ({ list }) => `${root}/${list.id}`,
        ),
        prepare: Effect.gen(function* () {
          const { fields: found } = yield* Effect.flatMap(
            send(HttpClientRequest.get("/fields/contact", { urlParams: { search: "wsctl", limit: pageOf } })),
            read(FieldList),
          );
          const there = Array.map(Predicate.isIterable(found) ? [...found] : Record.values(found), Struct.get("alias"));
          yield* Effect.forEach(
            Array.filter(Struct.keys(fields), (alias) => !Array.contains(there, alias)),
            (alias) =>
              Effect.flatMap(
                send(
                  HttpClientRequest.post("/fields/contact/new").pipe(
                    HttpClientRequest.bodyJsonUnsafe({ alias, ...fields[alias] }),
                  ),
                ),
                done,
              ),
            { discard: true },
          );
        }),
        put: Effect.fnUntraced(function* (one, known) {
          const before = known?.told.products ?? [];
          const body = {
            email: one.email,
            ...(yield* valuesOf(one)),
            // A product that somebody has no more is a tag to be taken off.
            tags: [...one.products, ...Array.map(Array.difference(before, one.products), (name) => `-${name}`)],
          };
          const changed =
            known === null
              ? null
              : yield* send(
                  HttpClientRequest.patch(`/contacts/${known.reference}/edit`).pipe(
                    HttpClientRequest.bodyJsonUnsafe(body),
                  ),
                );
          const answer =
            changed === null || changed.status === 404
              ? // A contact with the same address is changed by it, and no second one is made.
                yield* send(HttpClientRequest.post("/contacts/new").pipe(HttpClientRequest.bodyJsonUnsafe(body)))
              : changed;
          const { contact } = yield* read(Contact)(answer);
          const reference = `${contact.id}`;
          const left = yield* leftAt(contact);
          if (left === null) yield* Effect.flatMap(inSegment("add", reference), done);
          return { reference, leftAt: left };
        }),
        rejoin: Effect.fnUntraced(function* (reference) {
          yield* Effect.flatMap(send(HttpClientRequest.post(`/contacts/${reference}/dnc/email/remove`)), done);
          yield* Effect.flatMap(inSegment("add", reference), done);
        }),
        // Other segments there are no concern of wsctl.
        leave: (reference) => Effect.flatMap(inSegment("remove", reference), doneIfThere),
        forget: (reference) =>
          Effect.flatMap(send(HttpClientRequest.delete(`/contacts/${reference}/delete`)), doneIfThere),
        left: Effect.fnUntraced(function* (since) {
          const rows = yield* Effect.all([
            unsubscribed({ col: "date_added", expr: "gte", val: written(since) }),
            // It does not tell when that was, so these are all of them.
            takenOut(),
          ]);
          return Array.dedupe(Array.map(Array.flatten(rows), (row) => `${row.lead_id}`));
        }),
      };
    }),
});
