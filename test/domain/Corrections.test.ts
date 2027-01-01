import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, pipe, Schema, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { corrected, creditFor, creditOf } from "#domain/Corrections";
import * as Rate from "#domain/Rate";
import * as Tax from "#domain/Tax";

const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }));
const Lines = Schema.Array(
  Schema.Struct({
    amount: between(1, 10_000_000).pipe(Schema.brand("Amount")),
    taxable: Schema.Boolean,
    taxClassId: Schema.Null,
  }),
).check(Schema.isMinLength(1), Schema.isMaxLength(6));
const Policy = Schema.Struct({
  tax1: between(0, 30_000).pipe(Schema.brand("Rate")),
  tax2: between(0, 15_000).pipe(Schema.brand("Rate")),
  compound: Schema.Boolean,
  inclusive: Schema.Boolean,
});
/** What a service says of the taxed lines, as a share of each, if one is asked. */
const Said = Schema.NullOr(between(0, 15_000).pipe(Schema.brand("Rate")));
const Parts = Schema.Array(between(1, 99)).check(Schema.isMinLength(1), Schema.isMaxLength(8));

const policyOf = ({ compound, inclusive, tax1, tax2 }: typeof Policy.Type): Tax.Policy => ({
  tax1: { name: { en: "VAT" }, rate: tax1 },
  tax2: { name: { en: "City" }, rate: tax2 },
  isAsked: false,
  classes: [],
  place: null,
  taxedIn: null,
  compound,
  inclusive,
  perLine: false,
  reverseCharge: false,
});

const cents = (amount: number, taxable: boolean): Tax.Settled => ({
  amount: Amount.Amount.make(amount),
  taxable,
  taxClassId: null,
  tax: null,
});

const settled = (lines: typeof Lines.Type, said: typeof Said.Type): ReadonlyArray<Tax.Settled> =>
  Array.map(lines, (line) => ({
    ...line,
    tax: line.taxable && said !== null ? Rate.of(line.amount, said) : null,
  }));

const note = (totals: Tax.Totals) => ({ ...totals, kind: "credit_note" as const });

const isSound = ({ charges, subtotal, total }: Tax.Totals) =>
  total === subtotal + Tax.taxesOf({ charges }) &&
  Math.min(subtotal, total, ...Array.flatMap(charges, ({ amount, base }) => [amount, base])) >= 0;

/** The sums of a document, without what each tax is charged on. */
const sumsOf = ({ charges, subtotal, total }: Tax.Totals) => [
  subtotal,
  ...Array.map(charges, ({ amount }) => amount),
  total,
];

describe("Credit notes", () => {
  it.effect.prop(
    "over each line of an invoice come to the invoice, to the last cent",
    [Policy, Lines, Said],
    ([rates, priced, said]) =>
      Effect.sync(() => {
        const policy = policyOf(rates);
        const lines = settled(priced, said);
        const whole = Tax.compute(policy, lines);
        const notes = Array.reduce(lines, [] as ReadonlyArray<ReturnType<typeof note>>, (before, line, index) => {
          const left = corrected(whole, before);
          // The last one takes back all that is left.
          return [
            ...before,
            note(index === lines.length - 1 ? left : creditOf(policy, left, [line], Array.drop(lines, index + 1))),
          ];
        });
        assert.isTrue(Array.every(notes, isSound));
        const { charges, subtotal, total } = corrected(whole, notes);
        assert.deepStrictEqual([subtotal, total], [0, 0]);
        assert.isTrue(Array.every(charges, ({ amount, base }) => amount === 0 && base === 0));
      }),
  );

  it("over small lines whose taxes round to nothing take back all taxes before an untaxed line", () => {
    // 19 % of 15 cents is 2 cents, but of 3 cents nothing.
    const policy = policyOf({ tax1: Rate.Rate.make(19_000), tax2: Rate.zero, compound: false, inclusive: true });
    const lines = [...Array.replicate(cents(3, true), 5), cents(1, false)];
    const whole = Tax.compute(policy, lines);
    assert.deepStrictEqual(sumsOf(whole), [14, 2, 0, 16]);
    const notes = Array.reduce(Array.range(0, 4), [] as ReadonlyArray<ReturnType<typeof note>>, (before, index) => [
      ...before,
      note(
        creditOf(
          policy,
          corrected(whole, before),
          Array.take(Array.drop(lines, index), 1),
          Array.drop(lines, index + 1),
        ),
      ),
    ]);
    assert.isTrue(Array.every(notes, isSound));
    assert.deepStrictEqual(sumsOf(corrected(whole, notes)), [1, 0, 0, 1]);
  });

  it.effect.prop(
    "for what is paid back take the same part of each line and tax",
    [Policy, Lines, Said, Parts],
    ([rates, priced, said, parts]) =>
      Effect.sync(() => {
        const policy = policyOf(rates);
        const lines = settled(priced, said);
        const amounts = Array.map(lines, ({ amount }) => amount);
        const [left, rest] = Array.reduce(
          parts,
          [Tax.compute(policy, lines), amounts as ReadonlyArray<Amount.Amount>] as const,
          ([before, remaining], percent) => {
            const amount = Amount.scale(before.total, percent, 100);
            if (amount <= 0 || amount >= before.total) return [before, remaining] as const;
            const { lines: taken, totals } = creditFor(amount, before, policy.inclusive, remaining);
            assert.isTrue(isSound(totals));
            assert.strictEqual(Amount.sumAll(taken), policy.inclusive ? totals.total : totals.subtotal);
            return [
              corrected(before, [note(totals)]),
              Array.zipWith(remaining, taken, (line, part) => Amount.subtract(line, part)),
            ] as const;
          },
        );
        assert.isTrue(isSound(left));
        assert.isTrue(Array.every(rest, (line) => line >= 0));
        assert.strictEqual(Amount.sumAll(rest), policy.inclusive ? left.total : left.subtotal);
      }),
  );

  it.effect.prop(
    "and invoices charge the same for both halves of a rate, as the law wants it in India",
    [Schema.Struct({ ...Struct.pick(Policy.fields, ["inclusive", "tax1"]), perLine: Schema.Boolean }), Lines, Parts],
    ([{ inclusive, perLine, tax1 }, priced, parts]) =>
      Effect.sync(() => {
        const halves = { ...policyOf({ tax1, tax2: tax1, compound: false, inclusive }), perLine };
        const whole = Tax.compute(halves, settled(priced, null));
        const notes = Array.reduce(parts, [] as ReadonlyArray<ReturnType<typeof note>>, (before, part) => {
          const left = corrected(whole, before);
          const amount = Amount.scale(left.total, part, 100);
          if (amount === 0 || amount === left.total) return before;
          const { totals } = creditFor(amount, left, inclusive, []);
          // Once there is no net amount any more, nothing can take what cannot be halved.
          return totals.subtotal === left.subtotal ? before : [...before, note(totals)];
        });
        for (const totals of [whole, ...notes, corrected(whole, notes)]) {
          assert.isTrue(isSound(totals));
          const [first, second] = totals.charges;
          if (tax1 > 0) assert.deepStrictEqual(first?.amount, second?.amount);
        }
      }),
  );

  it("take back what is left of an invoice of which only taxes are left", () => {
    // Of a few cents the net amount can be gone before the taxes are.
    const cent = { rate: Rate.Rate.make(19_000), base: Amount.zero, amount: Amount.Amount.make(1) };
    const left: Tax.Totals = {
      subtotal: Amount.zero,
      charges: [
        { ...cent, level: 1, name: { en: "VAT" } },
        { ...cent, level: 2, name: { en: "City" } },
      ],
      total: Amount.Amount.make(2),
    };
    const { lines, totals } = creditFor(Amount.Amount.make(1), left, false, [Amount.zero]);
    assert.deepStrictEqual(sumsOf(totals), [0, 1, 0, 1]);
    assert.deepStrictEqual(lines, [Amount.zero]);
  });

  it("leave a discount no larger than it was", () => {
    const lines = Array.map([1000, -333, 250], (amount) => Amount.Amount.make(amount));
    const left = Tax.compute(
      policyOf({ tax1: Rate.zero, tax2: Rate.zero, compound: false, inclusive: false }),
      Array.map(lines, (amount) => ({ amount, taxable: false, taxClassId: null, tax: null })),
    );
    const { lines: taken } = creditFor(Amount.Amount.make(100), left, false, lines);
    assert.strictEqual(Amount.sumAll(taken), 100);
    const signs = pipe(
      Array.zipWith(lines, taken, (line, part) => [line, part] as const),
      Array.every(([line, part]) => part === 0 || (part > 0 === line > 0 && Math.abs(part) <= Math.abs(line))),
    );
    assert.isTrue(signs);
  });
});
