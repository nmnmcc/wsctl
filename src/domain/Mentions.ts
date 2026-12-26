/** Names with an @ in what staff write to each other. */
import { Array, Order, pipe, RegExp, Schema, String } from "effect";

import { ProjectId, TicketId } from "./Ids.ts";
import { CustomerName } from "./Reference.ts";
import { TicketNumber } from "./Support.ts";

interface Named {
  readonly name: string;
}

const longestFirst = Order.mapInput(Order.flip(Order.Number), ({ name }: Named) => name.length);

/**
 * Those of some people whom a text names with an @ before their name.
 *
 * **Example** (A longer name is not taken for a shorter one)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { mentionedIn } from "#domain/Mentions";
 *
 * const ann = { name: "Ann" };
 * const annLee = { name: "Ann Lee" };
 *
 * deepStrictEqual(mentionedIn("Can you have a look, @ann lee?", [ann, annLee]), [annLee]);
 * deepStrictEqual(mentionedIn("Write to info@ann.example.", [ann, annLee]), []);
 * ```
 */
export const mentionedIn = <A extends Named>(text: string, people: ReadonlyArray<A>): ReadonlyArray<A> =>
  pipe(
    Array.sort(people, longestFirst),
    Array.mapAccum(text, (rest, person): readonly [string, ReadonlyArray<A>] => {
      // What stands before an @ within an address is a letter, a digit or a sign that addresses have.
      const named = new RegExp.RegExp(`(?<![\\w.+-])@${RegExp.escape(person.name)}`, "gi");
      const left = String.replaceAll(named, "")(rest);
      return [left, left === rest ? [] : [person]];
    }),
    ([, found]) => Array.flatten(found),
  );

/**
 * The names with an @ before them that none of some people has.
 *
 * **Example** (A name that is not whole)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { strangersIn } from "#domain/Mentions";
 *
 * const grace = { name: "Grace Hopper" };
 *
 * deepStrictEqual(strangersIn("@Grace Hopper knows it, and so does @Gr", [grace]), ["Gr"]);
 * deepStrictEqual(strangersIn("Write to info@grace.example.", [grace]), []);
 * ```
 */
export const strangersIn = (text: string, people: ReadonlyArray<Named>): ReadonlyArray<string> => {
  const rest = Array.reduce(Array.sort(people, longestFirst), text, (left, { name }) =>
    String.replaceAll(new RegExp.RegExp(`(?<![\\w.+-])@${RegExp.escape(name)}`, "gi"), "")(left),
  );
  return pipe(
    Array.fromIterable(String.matchAll(/(?<![\w.+-])@(\p{L}[\p{L}\p{N}'’-]*)/gu)(rest)),
    Array.flatMap(([, name]) => Array.fromNullishOr(name)),
    Array.dedupe,
  );
};

/** What the note or the message is about in which somebody was named. */
export const MentionPlace = Schema.TaggedUnion({
  Ticket: { id: TicketId, number: TicketNumber, subject: Schema.String },
  Project: { id: ProjectId, title: Schema.String },
  Customer: { customer: CustomerName },
});
export type MentionPlace = typeof MentionPlace.Type;
