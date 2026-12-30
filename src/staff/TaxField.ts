/** Whether something is taxed, with the taxes that whoever pays for it has to pay, and its tax class where there are some. */
import { Array, Function, Option } from "effect";

import type * as Fields from "#components/Fields";
import type * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import { levelsOf, type Policy, type Taxable } from "#domain/Tax";
import type { TaxClassName } from "#domain/TaxClasses";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

interface Reads {
  readonly texts: StaffTexts;
  readonly visit: { readonly taxClasses: ReadonlyArray<TaxClassName> };
}

type Written = typeof Taxable.Encoded;

/** What a form says of the taxes on something. */
type Cells<Whole> = { readonly [Name in keyof Written]: Form.Cell<Written[Name], Whole> };

/** What a class is called. Nothing if something is of none. */
export const classNamed = ({ taxClasses }: Reads["visit"], taxClassId: string | null): string | null =>
  Option.match(
    Array.findFirst(taxClasses, ({ id }) => id === taxClassId),
    { onNone: () => null, onSome: ({ name }) => name },
  );

/** Nobody is asked for the class as long as there are none, nor of what is not taxed at all. */
export const TaxClassField = <M, Whole extends object>(
  fields: Fields.Fields<M, Whole>,
  { texts: { setup }, visit }: Reads,
  { taxable, taxClassId }: Cells<Whole>,
  hint?: string,
) =>
  (taxable.value || taxClassId.value !== null) &&
  Array.isReadonlyArrayNonEmpty(visit.taxClasses) &&
  fields.optionalSelect<string>(taxClassId, {
    label: setup.taxRules.classes.one,
    none: setup.taxRules.classes.none,
    hint,
    options: Array.map(visit.taxClasses, ({ id, name }) => ({ value: id, label: name })),
  });

export const TaxFields = <M, Whole extends object>(
  fields: Fields.Fields<M, Whole>,
  { texts, visit, words: { format } }: Reads & { readonly words: Wording },
  cells: Cells<Whole>,
  policy: Policy,
  /** What it was before somebody changed it. */
  before?: Written,
  former: (text: string) => string = Function.identity,
) => {
  const { fee: own } = texts.support;
  const { taxable, taxClassId } = cells;
  const { inclusive } = policy;
  const { tax1, tax2 } = levelsOf(policy, taxClassId.value);
  const rates = Array.filter([tax1.rate, tax2.rate], (rate) => rate > 0);
  const all = format.list(Array.map(rates, format.rate));
  const taxed = Array.isReadonlyArrayEmpty(rates) ? own.taxFree : inclusive ? own.taxIncluded(all) : own.taxAdded(all);
  return [
    fields.select<"taxed" | "untaxed">(
      {
        path: taxable.path,
        value: taxable.value ? "taxed" : "untaxed",
        set: (tax) => taxable.set(tax === "taxed"),
      },
      {
        label: own.tax,
        hint:
          before === undefined || before.taxable === taxable.value
            ? undefined
            : former(before.taxable ? taxed : own.untaxed),
        options: [
          { value: "taxed", label: taxed },
          { value: "untaxed", label: own.untaxed },
        ],
      },
    ),
    TaxClassField(
      fields,
      { texts, visit },
      cells,
      before === undefined || before.taxClassId === taxClassId.value
        ? undefined
        : former(classNamed(visit, before.taxClassId) ?? texts.setup.taxRules.classes.none),
    ),
  ];
};
