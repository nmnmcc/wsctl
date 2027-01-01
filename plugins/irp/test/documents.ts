/** Documents of an invented company in Bengaluru, as wsctl issues them. */
import { Domain, type InvoiceSystem, Money } from "@nmnmcc/wsctl/plugin";
import { document, first } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, String, Struct } from "effect";

const { Amount, Rate } = Money;
type Document = InvoiceSystem.Document;
type Line = Document["lines"][number];

export const amount = (units: number) => Amount.Amount.make(units);
export const day = (text: string) => Domain.CalendarDate.make(text);

export const place = (country: string, locality: string, postcode: string, ...lines: [string, ...Array<string>]) => ({
  country: Domain.CountryCode.make(country),
  area: "",
  locality,
  district: "",
  postcode,
  sortingCode: "",
  lines,
});

const tax = (name: string, percent: number, units: number): Line["taxes"][number] => ({
  name,
  rate: Rate.Rate.make(percent * 1000),
  amount: amount(units),
});

/** Something without a tax, of the usual kind unless something else is said. */
export const line = (net: number, more: Partial<Line> = {}): Line => ({
  description: "Web hosting",
  code: "998315",
  period: { start: day("2026-03-04"), end: day("2026-04-03") },
  net: amount(net),
  category: "S",
  taxes: [],
  ...more,
});

/** The same within a state, with both halves of the tax. */
export const within = (net: number, halves: readonly [number, number], percent = 18, more: Partial<Line> = {}): Line =>
  line(net, { taxes: [tax("CGST", percent / 2, halves[0]), tax("SGST", percent / 2, halves[1])], ...more });

/** The same between two states, or for somebody abroad. */
export const between = (net: number, units: number, percent = 18, more: Partial<Line> = {}): Line =>
  line(net, { taxes: [tax("IGST", percent, units)], ...more });

/** A document with these lines, and their sum. */
export const having = (lines: Document["lines"]): Pick<Document, "lines" | "total"> => ({
  lines,
  total: Amount.sumAll(Array.flatMap(lines, ({ net, taxes }) => [net, ...Array.map(taxes, Struct.get("amount"))])),
});

/** 1000.00 rupees with 18 % for a company in the same state. */
export const invoice = {
  ...document,
  number: "INV/2026/42",
  currency: { code: Domain.CurrencyCode.make("INR"), decimals: 2 },
  seller: {
    name: "Udaharan Hosting Private Limited",
    taxId: "29AABCU9603R1ZJ",
    registration: "CIN U72900KA2015PTC123456",
    address: { ...place("IN", "Bengaluru", "560001", "5 M. G. Road", "2nd floor"), area: "KA" },
    email: "billing@example.in",
    phone: "+918012345678",
  },
  buyer: {
    name: "Namuna Traders LLP",
    taxId: "29AAGCB7383J1Z4",
    isCompany: true,
    address: { ...place("IN", "Mysuru", "570 001", "12 Sayyaji Rao Road"), area: "KA" },
    receivesAt: "",
  },
  ...having([within(1000_00, [90_00, 90_00])]),
  account: null,
} satisfies Document;

/** Companies in another state and abroad, and a private person. */
export const elsewhere = {
  ...invoice.buyer,
  name: "Misal Software Pvt. Ltd.",
  taxId: "27AAPFU0939F1ZV",
  address: { ...place("IN", "Pune", "411001", "7 Laxmi Road"), area: "MH" },
} satisfies Document["buyer"];
export const german: Document["buyer"] = {
  ...invoice.buyer,
  name: "Rechen GmbH",
  taxId: "DE123456789",
  address: place("DE", "Berlin", "10117", "Unter den Linden 1"),
};
export const person: Document["buyer"] = { ...invoice.buyer, name: "Asha Rao", taxId: "", isCompany: false };

/** A note for the invoice, two weeks later. */
export const note = (kind: "credit_note" | "debit_note", number: string, lines: Document["lines"]): Document => ({
  ...invoice,
  kind,
  number,
  issuedOn: day("2026-03-20"),
  issuedAt: DateTime.makeUnsafe("2026-03-20T05:06:07Z"),
  dueOn: null,
  corrects: { number: invoice.number, issuedOn: invoice.issuedOn },
  ...having(lines),
});

/** What wsctl knows once the invoice was registered. */
export const after = (taken: Document): InvoiceSystem.Before => ({
  ...first,
  taken: [{ document: taken, memory: null, registered: String.repeat(64)("0") }],
});
