/**
 * The file with which QuickBooks Online imports invoices, as its help describes it. It asks which column is which and what each
 * tax code is, so both have names here that say it.
 * https://quickbooks.intuit.com/learn-support/en-uk/help-article/import-export-files/import-multiple-invoices/L7E9Xrd8l_GB_en_GB
 */
import { Bookkeeper, Exporter, Money } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, pipe, Result, Schema, String } from "effect";

const columns = [
  "InvoiceNo",
  "Customer",
  "InvoiceDate",
  "DueDate",
  "ItemDescription",
  "ItemAmount",
  "ItemTaxCode",
  "Currency",
  "Memo",
];

/** What a rate is called here. Nobody can say it of a tax whose country is not known. */
const codeOf = ({ isReverseCharge, seller, taxedIn }: Exporter.Written, percent: number): string | null => {
  if (isReverseCharge) return "Reverse charge";
  if (taxedIn === null) return null;
  return taxedIn === seller ? `${percent}%` : `${taxedIn} ${percent}%`;
};

const dayOf = (day: string): string => Array.join(Array.reverse(String.split("-")(day)), "/");

export const quickbooks = Exporter.make({
  settings: Schema.Struct({}),
  open: () =>
    Effect.succeed({
      columns,
      rows: (bill, { company, name, number: customer }) => {
        const { corrects, currency, dueOn, issuedOn, kind, number, taxed, untaxed } = bill;
        if (kind === "credit_note") return Result.fail("correction");
        // QuickBooks takes the tax out of what is charged with it.
        if (!Bookkeeper.isComputable(bill)) return Result.fail("rounding");
        const row = (code: string, amount: Money.Amount.Amount) => [
          number,
          String.trim(`${company === "" ? name : company} (${customer})`),
          dayOf(issuedOn),
          dayOf(dueOn ?? issuedOn),
          number,
          Money.Amount.format(amount, currency.decimals),
          code,
          currency.code,
          corrects ?? "",
        ];
        const free = row("No tax", untaxed);
        return pipe(
          Result.all(
            Array.map(taxed, ({ amount, percent, tax }) => {
              const code = codeOf(bill, percent ?? 0);
              return code === null
                ? Result.fail("unplaced" as const)
                : Result.succeed(row(code, Money.Amount.sum(amount, tax)));
            }),
          ),
          Result.map((some) =>
            Array.isArrayNonEmpty(some)
              ? untaxed === Money.Amount.zero
                ? some
                : Array.append(some, free)
              : Array.of(free),
          ),
        );
      },
      most: { documents: 100, rows: 1000 },
    }),
});
