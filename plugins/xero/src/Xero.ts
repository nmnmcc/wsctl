/**
 * The file with which Xero imports invoices and credit notes, as its help describes it: a row for each line, with the titles of
 * its template. https://central.xero.com/s/article/Import-customer-invoices
 */
import { type Bookkeeper, Exporter, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, pipe, Result, Schema, String } from "effect";

const Settings = Schema.Struct({
  account: Setting.Line,
  dates: Setting.Choice(["dayFirst", "monthFirst"]),
  rates: Setting.TaxNames,
  untaxed: Setting.Line,
  reverseCharge: Setting.OptionalLine,
});

/** The titles of the template, which stay as they are there, and the one that says a tax as it was charged. */
const columns = [
  "*ContactName",
  "EmailAddress",
  "POAddressLine1",
  "POAddressLine2",
  "POAddressLine3",
  "POAddressLine4",
  "POCity",
  "PORegion",
  "POPostalCode",
  "POCountry",
  "*InvoiceNumber",
  "Reference",
  "*InvoiceDate",
  "*DueDate",
  "InventoryItemCode",
  "*Description",
  "*Quantity",
  "*UnitAmount",
  "Discount",
  "*AccountCode",
  "*TaxType",
  "TaxAmount",
  "TrackingName1",
  "TrackingOption1",
  "TrackingName2",
  "TrackingOption2",
  "Currency",
  "BrandingTheme",
] as const;
type Column = (typeof columns)[number];

const countries = new Intl.DisplayNames("en", { type: "region" });

const placeOf = (where: NonNullable<Bookkeeper.Buyer["where"]>): Partial<Record<Column, string>> => {
  const country = { POCountry: countries.of(where.country) ?? where.country };
  // Of some nobody knows more than the country.
  if (where.lines === undefined) return country;
  const [first = "", second = "", third = "", ...others] = where.lines;
  return {
    ...country,
    POAddressLine1: first,
    POAddressLine2: second,
    POAddressLine3: third,
    POAddressLine4: Array.join(others, ", "),
    POCity: where.locality,
    PORegion: where.area,
    POPostalCode: where.postcode,
  };
};

/** Two customers can have the same name, and Xero tells contacts by nothing else. */
const contactOf = ({ company, email, name, number, where }: Bookkeeper.Buyer): Partial<Record<Column, string>> => ({
  "*ContactName": String.trim(`${company === "" ? name : company} (${number})`),
  EmailAddress: email ?? "",
  ...(where !== null && placeOf(where)),
});

const dayIn = (dates: (typeof Settings.Type)["dates"], written: string): string => {
  const [year, month = "", day = ""] = String.split("-")(written);
  return Array.join(dates === "dayFirst" ? [day, month, year] : [month, day, year], "/");
};

export const xero = Exporter.make({
  settings: Settings,
  open: ({ account, dates, rates, reverseCharge, untaxed }) =>
    Effect.succeed({
      columns,
      rows: (bill, buyer) => {
        const { corrects, currency, dueOn, issuedOn, kind, number, taxed } = bill;
        const signed = (amount: Money.Amount.Amount) =>
          Money.Amount.format(kind === "credit_note" ? Money.Amount.negate(amount) : amount, currency.decimals);
        const nameOf = (percent: number) =>
          bill.isReverseCharge
            ? reverseCharge === ""
              ? null
              : reverseCharge
            : Setting.taxNameIn(rates, bill, percent);
        const head = {
          ...contactOf(buyer),
          "*InvoiceNumber": number,
          Reference: corrects ?? "",
          "*InvoiceDate": dayIn(dates, issuedOn),
          "*DueDate": dayIn(dates, dueOn ?? issuedOn),
          "*Description": number,
          "*Quantity": "1",
          "*AccountCode": account,
          Currency: currency.code,
        };
        const row = (type: string, amount: Money.Amount.Amount, tax: Money.Amount.Amount) => {
          const fields: Partial<Record<Column, string>> = {
            ...head,
            "*UnitAmount": signed(amount),
            "*TaxType": type,
            TaxAmount: signed(tax),
          };
          return Array.map(columns, (column) => fields[column] ?? "");
        };
        const free = row(untaxed, bill.untaxed, Money.Amount.zero);
        return pipe(
          Result.all(
            Array.map(taxed, ({ amount, percent, tax }) => {
              const name = nameOf(percent ?? 0);
              return name === null ? Result.fail("unplaced" as const) : Result.succeed(row(name, amount, tax));
            }),
          ),
          Result.map((some) =>
            Array.isArrayNonEmpty(some)
              ? bill.untaxed === Money.Amount.zero
                ? some
                : Array.append(some, free)
              : Array.of(free),
          ),
        );
      },
      // Xero recommends no more rows.
      most: { documents: null, rows: 500 },
    }),
});
