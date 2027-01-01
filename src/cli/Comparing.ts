/** The command `import compare`: it lets wsctl invoice some days beside another system, and tells where the two differ. */
import { Array, Console, Effect, Option, Result, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { addDays, CalendarDate } from "#domain/CalendarDate";
import { ComparedDays, type ComparedInvoice, ImportComparison, type InvoiceDifference } from "#domain/ImportComparison";
import type { Format } from "#localization/Format";
import { explained } from "#server/http/Elsewhere";
import * as Imports from "#server/Imports";
import * as Installations from "#server/Installations";

import { answer, format, json, table } from "./Answering.ts";
import { codes, Ended } from "./Ending.ts";
import { gathered, planName, readFiles, readPlan } from "./Importing.ts";

const describedBy = ({ lines }: ComparedInvoice): string =>
  Array.join(Array.dedupe(Array.map(lines, ({ description }) => description)), ", ");

const differenceText = ({ currency, customer, here, there }: InvoiceDifference, words: Format): string => {
  const about = `${customer.name} (${customer.id})`;
  const costing = ({ tax, total }: ComparedInvoice) =>
    `${words.money({ amount: total, currency })}${tax === 0 ? "" : ` with ${words.money({ amount: tax, currency })} tax`}`;
  const told = (invoice: ComparedInvoice) =>
    Array.join(
      [...Array.fromNullishOr(invoice.number), words.day(invoice.issuedOn), costing(invoice), describedBy(invoice)],
      ", ",
    );
  if (here === null) return there === null ? about : `${about}: only there: ${told(there)}`;
  if (there === null) return `${about}: only here: ${told(here)}`;
  return `${about}: ${told(there)}, but here ${costing(here)} on ${words.day(here.issuedOn)}`;
};

const shiftText = (days: number, { number }: Format): string => {
  const size = Math.abs(days);
  return `${number(size)} ${size === 1 ? "day" : "days"} ${days < 0 ? "earlier" : "later"} here`;
};

const comparisonText = Effect.fnUntraced(function* (comparison: ImportComparison) {
  const words = yield* format;
  const { differences, equal, faults, from, laterFaults, others, refused, shifts, sums, until } = comparison;
  if (faults.length + laterFaults.length > 0) {
    return Array.join(
      [
        ...gathered(faults, words),
        ...Array.map(gathered(laterFaults, words), (line) => `${line} (in the later folder)`),
        "Nothing was compared, as the files cannot be read as they are.",
      ],
      "\n",
    );
  }
  const counted = (count: number) => `${words.number(count)} ${count === 1 ? "invoice" : "invoices"}`;
  return Array.join(
    [
      ...Array.map(differences, (difference) => `✗ ${differenceText(difference, words)}`),
      ...(refused === 0
        ? []
        : [
            `! ${words.number(refused)} records are rejected, and wsctl invoices nothing for them. Try the import first.`,
          ]),
      `${words.day(addDays(from, 1))} to ${words.day(until)}:`,
      table([
        ["The same", counted(equal)],
        ...Array.map(shifts, ({ count, days }) => [`  ${shiftText(days, words)}`, counted(count)] as const),
        ["Different", counted(differences.length)],
        ...(others === 0 ? [] : [["Ordered since, not compared", counted(others)] as const]),
        ...Array.map(
          sums,
          ({ here, there }) => ["Together", `${words.money(there)} there, ${words.money(here)} here`] as const,
        ),
      ]),
      "Nothing of it stays here.",
    ],
    "\n",
  );
});

const folderOf = (name: string, text: string) =>
  Argument.Directory(name, { mustExist: true }).pipe(Argument.withDescription(text));

const dayOf = (name: string, text: string) =>
  Flag.String(name).pipe(Flag.withSchema(CalendarDate), Flag.withDescription(text), Flag.optional);

/** The day on which a folder was written. */
const writtenOn = (given: Option.Option<CalendarDate>, folder: string, flag: string, own: CalendarDate | undefined) =>
  Effect.fromOption(Option.orElse(given, () => Option.fromUndefinedOr(own))).pipe(
    Effect.mapError(
      () =>
        new Ended({
          code: codes.usage,
          says: `Nobody knows on which day ${folder} was written. Say it with --${flag} 2026-12-31, or as "readOn" in its ${planName}.`,
        }),
    ),
  );

export const compare = Command.make(
  "compare",
  {
    first: folderOf("first", "The folder with everything as it was on the first day, and the plan, import.json"),
    later: folderOf("later", "The folder with the invoices as they were on the last day"),
    from: dayOf("from", "The day on which the first folder was written, if its plan does not say so"),
    until: dayOf("until", "The day on which the later folder was written, if its plan does not say so"),
    json,
  },
  Effect.fnUntraced(function* (asked) {
    if (!(yield* Installations.isSetUp)) {
      return yield* new Ended({ code: codes.configuration, says: "wsctl is not set up yet. `wsctl install` does it." });
    }
    const plan = yield* readPlan(asked.first);
    const { readOn } = yield* readPlan(asked.later);
    const days = Schema.decodeResult(ComparedDays)({
      from: yield* writtenOn(asked.from, asked.first, "from", plan.readOn),
      until: yield* writtenOn(asked.until, asked.later, "until", readOn),
    });
    if (Result.isFailure(days)) {
      return yield* new Ended({
        code: codes.usage,
        says: "The later folder has to be written after the first one, and at most a year after it.",
      });
    }
    const comparison = yield* explained(
      Imports.compare(yield* readFiles(asked.first), yield* readFiles(asked.later), { plan, days: days.success }),
    );
    yield* asked.json
      ? answer(ImportComparison, comparison)
      : Effect.flatMap(comparisonText(comparison), (text) => Console.log(text));
    const { differences, faults, laterFaults, refused } = comparison;
    return yield* differences.length + faults.length + laterFaults.length + refused === 0
      ? Effect.void
      : Effect.fail(new Ended({ code: codes.attention }));
  }),
).pipe(
  Command.withDescription(
    "Let wsctl invoice the days between two readings of another system, and say where the two differ",
  ),
);
