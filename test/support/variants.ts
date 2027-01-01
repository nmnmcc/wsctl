/** Documents of operators in the countries that have a variant of Peppol of their own, each for a customer who has the same. */
import { Array } from "effect";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { PostalAddress, Source } from "#domain/Electronic";
import type { Scheme } from "#domain/Peppol";
import * as Rate from "#domain/Rate";
import * as Tax from "#domain/Tax";
import { CountryCode, CurrencyCode } from "#domain/Text";

import { reduced, sample, taxedAt } from "./einvoice.ts";

type Bill = Omit<Source, "totals">;
type Kind = Source["kind"];

/** A document with what its lines come to. */
export const charged = (bill: Bill): Source => ({
  ...bill,
  totals: Tax.compute(
    bill.policy,
    Array.map(bill.lines, (line) => ({ ...line, tax: null })),
  ),
});

/** A line that is taxed as most things are. */
export const sold = (
  description: string,
  amount: number,
  others: Partial<Source["lines"][number]> = {},
): Source["lines"][number] => ({
  description,
  amount: Amount.make(amount),
  taxable: true,
  taxClassId: null,
  code: "",
  attributes: [],
  period: null,
  ...others,
});

const month = { start: CalendarDate.make("2026-12-01"), end: CalendarDate.make("2027-01-01") };

const place = (country: string, city: string, postcode: string, line: string): PostalAddress => ({
  lines: [line],
  city,
  postcode,
  subdivision: "",
  country: CountryCode.make(country),
});

interface Company {
  readonly name: string;
  readonly taxId: string;
  readonly address: PostalAddress;
  readonly peppol: readonly [Scheme, string];
}

/** What one company bills another: hosting for a month, a domain that is not taxed, and a discount. */
const between = (
  kind: Kind,
  seller: Company,
  buyer: Company,
  { currency, decimals, percent }: { readonly currency: string; readonly decimals: number; readonly percent: number },
): Bill => ({
  ...sample("peppol", kind),
  currency: { code: CurrencyCode.make(currency), decimals },
  seller: {
    ...sample("peppol", kind).seller,
    name: seller.name,
    taxId: seller.taxId,
    address: seller.address,
    peppolId: { scheme: seller.peppol[0], value: seller.peppol[1] },
  },
  buyer: {
    name: buyer.name,
    taxId: buyer.taxId,
    address: buyer.address,
    email: "accounts@example.org",
    peppolId: { scheme: buyer.peppol[0], value: buyer.peppol[1] },
    leitwegId: null,
    reference: "PO-7",
  },
  payment: { means: "transfer", account: { id: "12345678", bic: "", name: seller.name } },
  policy: taxedAt(percent),
  untaxed: { category: "E", reason: "Exempt from the tax" },
  lines: [
    sold("Hosting L", 1000, { period: month }),
    sold("example.org", 1200, { taxable: false }),
    sold("Discount", -100),
  ],
});

const sydney: Company = {
  name: "Hosting Pty Ltd",
  taxId: "ABN 47 555 222 000",
  address: place("AU", "Sydney", "2000", "1 Harbour Street"),
  peppol: ["0151", "47555222000"],
};
const melbourne: Company = {
  name: "Shop Pty Ltd",
  taxId: "57 946 356 658",
  address: place("AU", "Melbourne", "3000", "2 Station Street"),
  peppol: ["0151", "57946356658"],
};
const auckland: Company = {
  name: "Hosting Limited",
  taxId: "49-091-850",
  address: place("NZ", "Auckland", "1010", "3 Queen Street"),
  peppol: ["0088", "9429000000017"],
};
const tokyo: Company = {
  name: "ホスティング株式会社",
  taxId: "T1234567890123",
  address: place("JP", "千代田区", "100-0001", "千代田 1-1"),
  peppol: ["0221", "T1234567890123"],
};
const osaka: Company = {
  name: "商店株式会社",
  taxId: "T3210987654321",
  address: place("JP", "大阪市", "530-0001", "梅田 1-1"),
  peppol: ["0188", "3210987654321"],
};
const singapore: Company = {
  name: "Hosting Pte. Ltd.",
  taxId: "M2-1234567-K",
  address: place("SG", "Singapore", "049315", "1 Raffles Quay"),
  peppol: ["0195", "SGUEN200212345Z"],
};
const shop: Company = {
  name: "Shop Pte. Ltd.",
  taxId: "M2-7654321-K",
  address: place("SG", "Singapore", "238801", "2 Orchard Road"),
  peppol: ["0195", "SGUEN200254321Z"],
};

const dollars = { currency: "AUD", decimals: 2, percent: 10 };
export const australian = (kind: Kind): Source => charged(between(kind, sydney, melbourne, dollars));

/** With something that Japan taxes at its lower rate besides. */
const japan = (kind: Kind): Bill => {
  const bill = between(kind, tokyo, osaka, { currency: "JPY", decimals: 0, percent: 10 });
  return {
    ...bill,
    policy: {
      ...bill.policy,
      classes: [{ id: reduced, tax1: { name: {}, rate: Rate.Rate.make(8000) }, tax2: Tax.none, isAsked: false }],
    },
    lines: [...bill.lines, sold("お茶", 999, { taxClassId: reduced })],
  };
};
export const japanese = (kind: Kind): Source => charged(japan(kind));

const local = { currency: "SGD", decimals: 2, percent: 9 };
export const singaporean = (kind: Kind): Source => charged(between(kind, singapore, shop, local));

/** The same with prices in American dollars. */
const inDollars = (bill: Bill, exchange: NonNullable<Source["exchange"]>): Bill => ({
  ...bill,
  currency: { code: CurrencyCode.make("USD"), decimals: 2 },
  exchange,
});

const kinds = ["invoice", "credit_note", "debit_note"] as const;
const exported = between("invoice", sydney, auckland, dollars);

/** Each by what it is. */
export const variants: ReadonlyArray<readonly [string, Source]> = [
  ...Array.flatMap(kinds, (kind) => [
    [`${kind} in Australia`, australian(kind)] as const,
    [`${kind} in Japan`, japanese(kind)] as const,
    [`${kind} in Singapore`, singaporean(kind)] as const,
  ]),
  [
    "an export from Australia to New Zealand",
    charged({
      ...exported,
      policy: taxedAt(0, { reverseCharge: true }),
      translate: () => "GST-free export",
      lines: [sold("Hosting L", 1000)],
    }),
  ],
  [
    "what is outside of the tax in New Zealand",
    charged({
      ...between("invoice", auckland, auckland, { ...dollars, currency: "NZD", percent: 0 }),
      untaxed: { category: "O", reason: "Not registered for the tax" },
    }),
  ],
  [
    "prices of Australia that contain the tax, and are partly paid",
    charged({
      ...between("invoice", sydney, melbourne, dollars),
      policy: taxedAt(10, { inclusive: true }),
      lines: [sold("A", 1099), sold("B", 501), sold("C", 300, { taxable: false })],
      paid: Amount.make(400),
    }),
  ],
  [
    "prices of Australia in American dollars",
    charged(
      inDollars(between("invoice", sydney, melbourne, dollars), {
        currency: CurrencyCode.make("AUD"),
        decimals: 2,
        rate: 1.5234,
      }),
    ),
  ],
  [
    "a credit note of Japan in American dollars, with prices that contain the tax",
    charged(
      inDollars(
        { ...japan("credit_note"), policy: { ...japan("credit_note").policy, inclusive: true } },
        { currency: CurrencyCode.make("JPY"), decimals: 0, rate: 156.75 },
      ),
    ),
  ],
  [
    "what Japan taxes beside what is outside of its tax, on no day of its own",
    charged({
      ...japan("invoice"),
      untaxed: { category: "O", reason: "不課税" },
      lines: [sold("Setup", 5000), sold("保証金", 2000, { taxable: false })],
    }),
  ],
  [
    "a credit note of Singapore in American dollars",
    charged(
      inDollars(between("credit_note", singapore, shop, local), {
        currency: CurrencyCode.make("SGD"),
        decimals: 2,
        rate: 1.3481,
      }),
    ),
  ],
  ...Array.map(
    ["Z", "O"] as const,
    (category) =>
      [
        `what Singapore does not tax as ${category}, beside what it does`,
        charged({
          ...between("invoice", singapore, shop, local),
          untaxed: { category, reason: "Outside of the tax" },
        }),
      ] as const,
  ),
  [
    "what a company of Singapore sells that has no number for the tax",
    charged({
      ...between("invoice", { ...singapore, taxId: "" }, shop, { ...local, percent: 0 }),
      untaxed: { category: "O", reason: "Not registered for the tax" },
    }),
  ],
];
