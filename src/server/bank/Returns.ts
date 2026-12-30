/**
 * Debits that the operator has collected and that came back, as a statement tells of them. Each bank writes its own words
 * beside the money that it takes back, but all of them repeat what wsctl has called the debit, and most give the reason in
 * the codes of the banks.
 */
import { Array, Option, pipe, Record, Result, String } from "effect";

import type { DebitReturn } from "#domain/Debits";
import { DebitId } from "#domain/Ids";

import type { Statement } from "./Statement.ts";

/** What the codes of SEPA mean here. Those that say nothing of what is to be done are not among them. */
const reasons: Readonly<Record<string, DebitReturn>> = {
  AM04: "funds",
  // No such account, or one that is closed, blocked, takes no debits, or belongs to somebody who has died.
  AC01: "account",
  AC04: "account",
  AC06: "account",
  AC13: "account",
  AG01: "account",
  MD07: "account",
  MD01: "mandate",
  // The holder has their bank take no debits, or none of this operator.
  SL01: "mandate",
  MD06: "objection",
  MS02: "objection",
};

/** The name that both banks have for a debit. */
const referenced = /(?<![0-9a-f])([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})(?![0-9a-f])/iu;

/** The debit that a text names, if it names one. */
export const debitIn = (text: string): Option.Option<DebitId> =>
  pipe(
    // Some formats break their lines at a width, wherever that falls.
    [text, String.replaceAll(" ", "")(text)],
    Array.map(String.match(referenced)),
    Array.getSomes,
    Array.head,
    Option.map(([, ...parts]) => DebitId.make(String.toLowerCase(Array.join(parts, "-")))),
  );

const reasonIn = (text: string): DebitReturn =>
  pipe(
    Record.toEntries(reasons),
    Array.findFirst(([code]) => new RegExp(`(?<![A-Z0-9])${code}(?![A-Z0-9])`, "u").test(text)),
    Option.match({ onNone: () => "other" as const, onSome: ([, reason]) => reason }),
  );

/** The debits that came back, and why. */
export const returnsIn = (
  statements: ReadonlyArray<Statement>,
): ReadonlyArray<{ readonly id: DebitId; readonly reason: DebitReturn }> =>
  Array.filterMap(
    Array.flatMap(statements, ({ movements }) => movements),
    ({ amount, reference, text }) =>
      amount < 0
        ? Result.fromOption(
            Option.map(debitIn(`${reference} ${text}`), (id) => ({ id, reason: reasonIn(text) })),
            () => undefined,
          )
        : Result.failVoid,
  );
