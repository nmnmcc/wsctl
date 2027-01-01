/**
 * Programs that send mails to a list of people, such as Mailchimp. wsctl tells
 * them of the customers who want news, and learns from them who has left. One
 * is made with `make`: its settings, and how it is opened with them.
 *
 * @since 0.1.0
 */
import type { Effect } from "effect";

import type { MailingList } from "#server/modules/MailingList";
import type { ModuleError } from "#server/modules/ModuleError";

import { type MailingListKind, opening, type Services, type Settings } from "./Kinds.ts";

export type { Known, MailingList, Subscriber } from "#server/modules/MailingList";

/**
 * Makes a program with a list. wsctl looks every quarter of an hour who has
 * `left` there, whose consent then ends in wsctl too, and tells it of whoever
 * is new, has changed, wants no more news or is no customer any more. It asks
 * for one after the other. What the program refuses is shown to staff with
 * what it says, and tried again once something about the customer changes, and
 * what could not be reached is tried again a quarter of an hour later.
 *
 * **Example** (A program that knows people by their addresses)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Http, MailingList, Setting } from "@nmnmcc/wsctl/plugin"
 * import { database, json, open, subscriber } from "@nmnmcc/wsctl/plugin/testing"
 * import { DateTime, Effect, Schema } from "effect"
 * import { HttpClientRequest } from "effect/http"
 *
 * const List = Schema.Struct({ id: Schema.String })
 * const Person = Schema.Struct({ email: Schema.String, leftAt: Schema.NullOr(Schema.DateTimeUtcFromString) })
 *
 * const house = MailingList.make({
 *   settings: Schema.Struct({ key: Setting.Secret, list: Setting.Line }),
 *   open: ({ key, list }) =>
 *     Effect.map(Http.Http, ({ verifying }) => {
 *       const ask = (request: HttpClientRequest.HttpClientRequest) =>
 *         Http.exchange(
 *           verifying,
 *           request.pipe(
 *             HttpClientRequest.prependUrl(`https://mails.example.com/lists/${encodeURIComponent(list)}`),
 *             HttpClientRequest.bearerToken(key)
 *           )
 *         )
 *       const at = (reference: string) => `/people/${encodeURIComponent(reference)}`
 *       return {
 *         list: ask(HttpClientRequest.get("/")).pipe(
 *           Effect.flatMap(Http.json(List)),
 *           Effect.map(({ id }) => id)
 *         ),
 *         prepare: Effect.void,
 *         put: ({ email, name, paid }, known) =>
 *           HttpClientRequest.put(at(known?.reference ?? email)).pipe(
 *             HttpClientRequest.bodyJsonUnsafe({ email, name, paid: paid.amount }),
 *             ask,
 *             Effect.flatMap(Http.json(Person)),
 *             Effect.map((person) => ({ reference: person.email, leftAt: person.leftAt }))
 *           ),
 *         rejoin: (reference) => Effect.asVoid(ask(HttpClientRequest.post(`${at(reference)}/return`))),
 *         leave: (reference) => Effect.asVoid(ask(HttpClientRequest.post(`${at(reference)}/leave`))),
 *         forget: (reference) => Effect.asVoid(ask(HttpClientRequest.delete(at(reference)))),
 *         left: (since) =>
 *           ask(HttpClientRequest.get("/left", { urlParams: { since: DateTime.formatIso(since) } })).pipe(
 *             Effect.flatMap(Http.json(Schema.Array(Person))),
 *             Effect.map((people) => people.map(({ email }) => email))
 *           )
 *       }
 *     })
 * })
 *
 * const { reference } = await Effect.runPromise(
 *   open(house, { key: "one", list: "news" }, () => json({ email: subscriber.email, leftAt: null })).pipe(
 *     Effect.flatMap(({ opened }) => opened.put(subscriber, null)),
 *     Effect.scoped,
 *     Effect.provide(database())
 *   )
 * )
 *
 * deepStrictEqual(reference, "ada@example.com")
 * ```
 *
 * @since 0.1.0
 */
export const make = <S extends Settings>({
  open,
  settings,
}: {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<MailingList, ModuleError, Services>;
}): MailingListKind<S> => ({ settings, open: opening(settings, open) });
