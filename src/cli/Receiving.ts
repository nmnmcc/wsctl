/** The command `receive`: it takes in a message for the support departments, or says what would become of it. */
import { Array, Console, Effect, Predicate, Result, Schema, Stdio, String } from "effect";

import type { IncomingView } from "#domain/Incoming";
import { RefusedMail } from "#domain/Vocabulary";
import { texts } from "#localization/catalogs/en/staff/index";
import * as Inbound from "#server/Inbound";

import { format, table } from "./Answering.ts";
import { storing } from "./Equipping.ts";

const { logs, support, titles } = texts;
const { incoming: own, mails } = logs;

const report = Effect.fnUntraced(function* (mail: Omit<IncomingView, "id">) {
  const { list } = yield* format;
  const { customer, filter, findings, leftOut, outcome, reason, recipient, sender, subject, ticket } = mail;
  const proof = support.ticket.held.findings;
  const rows: ReadonlyArray<readonly [name: string, value: string | null]> = [
    [own.reason, reason === null ? null : own.reasons[reason]],
    [own.filter, filter],
    // A new one gets its number when the message really comes.
    [own.ticket, outcome === "opened" || ticket === null ? null : ticket.number],
    [titles.Customer, customer?.name ?? null],
    [own.from, sender],
    [mails.to, recipient],
    ["Subject", subject],
    ["SPF", findings === null ? null : proof[findings.spf]],
    ["DKIM", findings === null ? null : proof[findings.dkim]],
    ["DMARC", findings === null ? null : proof[findings.dmarc]],
    [own.leftOut, list(leftOut)],
  ];
  const known = Array.filterMap(rows, ([name, value]) =>
    Predicate.isNull(value) || String.isEmpty(value) ? Result.failVoid : Result.succeed([name, value] as const),
  );
  return [`${own.outcomes[outcome]}. Nothing was taken in.`, "", table(known)];
});

const isRefused = Schema.is(RefusedMail);

/** Says what would become of a message, and ends with the code that a mail server would get for it. */
const rehearse = Effect.gen(function* () {
  const { stdin } = yield* Stdio.Stdio;
  const mail = yield* Inbound.rehearse(stdin);
  const { reason } = mail;
  yield* Console.log(Array.join(yield* report(mail), "\n"));
  return isRefused(reason) ? yield* new Inbound.Undeliverable({ reason }) : undefined;
});

export const receive = Effect.fnUntraced(function* (asked: { readonly isRehearsed: boolean }) {
  // oxlint-disable-next-line effecttsgo/strict-effect-provide -- Nothing else of the program needs it.
  if (asked.isRehearsed) return yield* Effect.provide(rehearse, storing);
  const { stdin } = yield* Stdio.Stdio;
  // oxlint-disable-next-line effecttsgo/strict-effect-provide -- A mail server has to be told as well that this failed.
  return yield* Inbound.receive(stdin).pipe(Effect.provide(storing), Inbound.forMailServers);
});
