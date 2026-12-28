/** The tax returns of the operator with the figures of each period, and what was filed of them. */
import { and, eq } from "drizzle-orm";
import { Array, Effect, Equal, Option, pipe, Record, Schema, Stream, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import { NotFound } from "#domain/Errors";
import type { TaxReturnId } from "#domain/Ids";
import { companyCountry } from "#domain/Settings";
import type { Span } from "#domain/Spans";
import {
  areSameTerms,
  dueOn,
  type Filing,
  periodsOf,
  TaxFigure,
  type TaxFilingInput,
  type TaxPeriod,
  type TaxReturnInput,
  type TaxReturnList,
  type TaxReturnView,
  type TaxScope,
} from "#domain/TaxReturns";

import { actingAdmin } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import { asked, audit, first, known, Office } from "./Operation.ts";
import { taxesByMonth } from "./ReportQueries.ts";
import { questionOf } from "./Reports.ts";

const { assignments, taxFilings, taxReturns } = tables;

/** What was charged in a month, as the report on taxes knows it. */
const Monthly = Schema.Struct({
  ...TaxFigure.fields,
  month: CalendarDate.CalendarDate,
  /** The name of the tax in the language of the operator, by which they know it. */
  called: Schema.String,
  /** Whether the buyers pay the tax themselves. */
  isReversed: Schema.Boolean,
});
type Monthly = typeof Monthly.Type;
const decodeMonthly = Schema.decodeUnknownEffect(Schema.Struct({ figure: Schema.toCodecJson(Monthly) }));

const taxesIn = Effect.fnUntraced(function* (span: Span) {
  const { stream } = yield* Database;
  const question = yield* questionOf("taxes", span);
  return yield* stream(taxesByMonth(question)).pipe(
    Stream.mapEffect((row) => Effect.orDie(decodeMonthly(row))),
    Stream.map(Struct.get("figure")),
    Stream.runCollect,
  );
});

const belongsTo = (scope: TaxScope, { country, isReversed }: Monthly): boolean => {
  if (scope._tag === "ReverseCharge") return isReversed;
  const isNamed = country !== null && Array.contains(scope.countries, country);
  return !isReversed && isNamed === (scope._tag === "Within");
};

/** The figures of a period: what its months have in common is one of them. */
const figuresOf = (all: ReadonlyArray<Monthly>, scope: TaxScope, { from, until }: Span): ReadonlyArray<TaxFigure> =>
  pipe(
    all,
    Array.filter((one) => from <= one.month && one.month <= until && belongsTo(scope, one)),
    Array.groupBy(({ base, called, country, rate }) =>
      Array.join([country ?? "", `${rate}`, base.currency.code, called], " "),
    ),
    Record.values,
    Array.map((some): TaxFigure => {
      const { base, charged, country, rate, tax } = Array.lastNonEmpty(some);
      return {
        country,
        tax,
        rate,
        documents: Array.reduce(some, 0, (sum, { documents }) => sum + documents),
        base: { ...base, amount: Amount.sumAll(Array.map(some, (one) => one.base.amount)) },
        charged: { ...charged, amount: Amount.sumAll(Array.map(some, (one) => one.charged.amount)) },
      };
    }),
  );

/** What a tax is called says nothing about what is to be paid. */
const essential = (figures: ReadonlyArray<TaxFigure>) => Array.map(figures, Struct.omit(["tax"]));

const withFilings = {
  with: { filings: { with: { admin: { columns: { name: true } } } } },
} as const;

/** The buyers of so many months say which countries a return can name. */
const lookedBack = 12;

export const list = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const found = yield* read.query.taxReturns.findMany({ ...withFilings, orderBy: { name: "asc", id: "asc" } });
  const from = Array.reduce(
    Array.flatMap(found, (one) => Array.map(periodsOf(one, today), Struct.get("from"))),
    CalendarDate.addMonths(today, -lookedBack, 1),
    CalendarDate.min,
  );
  const taxes = yield* taxesIn({ from, until: today });
  const home = companyCountry(settings);
  return {
    countries: Array.dedupe([
      ...Array.fromNullishOr(home),
      ...Array.flatMap(taxes, ({ country }) => Array.fromNullishOr(country)),
      ...Array.flatMap(found, ({ scope }) => (scope._tag === "ReverseCharge" ? [] : scope.countries)),
    ]),
    returns: Array.map(found, ({ filings, ...one }): TaxReturnView => ({
      ...one,
      periods: Array.map(periodsOf(one, today), (span): TaxPeriod => {
        const figures = figuresOf(taxes, one.scope, span);
        const filing = Option.match(
          Array.findFirst(filings, ({ beginsOn }) => beginsOn === span.from),
          {
            onNone: () => null,
            onSome: ({ admin, ...filed }) => ({
              ...Struct.pick(filed, ["figures", "filedAt", "note"]),
              by: admin?.name ?? null,
            }),
          },
        );
        return {
          ...span,
          dueOn: dueOn(one, span),
          figures,
          filing,
          hasChanged: filing !== null && !Equal.equals(essential(filing.figures), essential(figures)),
        };
      }),
    })),
  } satisfies TaxReturnList;
}).pipe(Effect.withSpan("TaxReturns.list"));

/** The periods until the one of a day that were not filed, of each return the oldest first. */
const unfiled = Effect.fnUntraced(function* (until: CalendarDate.CalendarDate) {
  const { read } = yield* Database;
  const found = yield* read.query.taxReturns.findMany({
    with: { filings: { columns: { beginsOn: true } } },
    orderBy: { name: "asc", id: "asc" },
  });
  return Array.map(found, ({ filings, ...one }) =>
    pipe(
      periodsOf(one, until),
      Array.filter(({ from }) => !Array.some(filings, ({ beginsOn }) => beginsOn === from)),
      Array.map((span): Filing => ({ id: one.id, name: one.name, span, dueOn: dueOn(one, span) })),
      Array.reverse,
    ),
  );
});

/** What is to be filed next of each return that has a period which is over. */
export const waiting = Effect.gen(function* () {
  const { today } = yield* Office;
  const all = yield* unfiled(today);
  return Array.flatMap(all, (filings) =>
    Array.take(
      Array.filter(filings, ({ span }) => CalendarDate.isBefore(span.until, today)),
      1,
    ),
  );
}).pipe(Effect.withSpan("TaxReturns.waiting"));

/** What is due on some days, although its period may still run. */
export const dueWithin = Effect.fn("TaxReturns.dueWithin")(function* ({ from, until }: Span) {
  const all = yield* unfiled(until);
  return Array.filter(Array.flatten(all), (filing) => from <= filing.dueOn && filing.dueOn <= until);
});

const saved = (name: string) => audit({ _tag: "RecordSaved", record: "taxReturn", name });

export const add = Effect.fn("TaxReturns.add")(function* (input: TaxReturnInput) {
  const writer = yield* Writer;
  const { id } = yield* known(first(writer.insert(taxReturns).values(input).returning({ id: taxReturns.id })));
  yield* saved(input.name);
  return id;
});

/** A return that nobody else changes meanwhile, with how many periods of it were filed. */
const locked = Effect.fnUntraced(function* (id: TaxReturnId) {
  const writer = yield* Writer;
  const found = yield* asked(first(writer.select().from(taxReturns).where(eq(taxReturns.id, id)).for("update")));
  return { ...found, filed: yield* writer.$count(taxFilings, eq(taxFilings.returnId, id)) };
});

export const edit = Effect.fn("TaxReturns.edit")(function* (id: TaxReturnId, input: TaxReturnInput) {
  const writer = yield* Writer;
  const before = yield* locked(id);
  if (before.filed > 0 && !areSameTerms(before, input)) return yield* refuse("tax_return_filed");
  yield* writer.update(taxReturns).set(input).where(eq(taxReturns.id, id));
  return yield* saved(input.name);
});

export const remove = Effect.fn("TaxReturns.remove")(function* (id: TaxReturnId) {
  const writer = yield* Writer;
  const { filed, name } = yield* locked(id);
  if (filed > 0) return yield* refuse("tax_return_filed");
  yield* writer.delete(taxReturns).where(eq(taxReturns.id, id));
  return yield* audit({ _tag: "RecordDeleted", record: "taxReturn", name });
});

/** Notes that the return about a period was filed, with the figures of now. Once more, it takes the place of the note before. */
export const file = Effect.fn("TaxReturns.file")(function* (
  id: TaxReturnId,
  from: CalendarDate.CalendarDate,
  { note }: TaxFilingInput,
) {
  const writer = yield* Writer;
  const { now: filedAt, today } = yield* Office;
  const { name, scope, ...one } = yield* locked(id);
  const span = yield* Effect.fromOption(
    Array.findFirst(periodsOf(one, today), (period) => period.from === from),
    () => new NotFound(),
  );
  if (span.until >= today) return yield* refuse("tax_period_running");
  const figures = figuresOf(yield* taxesIn(span), scope, span);
  const filing = { endsOn: span.until, note, figures, filedAt, adminId: yield* actingAdmin };
  yield* writer
    .insert(taxFilings)
    .values({ returnId: id, beginsOn: from, ...filing })
    .onConflictDoUpdate({ target: [taxFilings.returnId, taxFilings.beginsOn], set: filing });
  // The next period has a day of its own. Whoever looks after the return goes on with it.
  yield* writer.update(assignments).set({ dueOn: null }).where(eq(assignments.id, id));
  return yield* audit({ _tag: "TaxReturnFiled", name, span });
});

/** Takes such a note back. */
export const takeBack = Effect.fn("TaxReturns.takeBack")(function* (id: TaxReturnId, from: CalendarDate.CalendarDate) {
  const writer = yield* Writer;
  const { name } = yield* locked(id);
  const { until } = yield* asked(
    first(
      writer
        .delete(taxFilings)
        .where(and(eq(taxFilings.returnId, id), eq(taxFilings.beginsOn, from)))
        .returning({ until: taxFilings.endsOn }),
    ),
  );
  yield* audit({ _tag: "TaxFilingTakenBack", name, span: { from, until } });
});
