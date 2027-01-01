/** Documents of an invented company in Warsaw, as wsctl issues them. */
import { Domain, type InvoiceSystem, Money } from "@nmnmcc/wsctl/plugin";
import { document, first } from "@nmnmcc/wsctl/plugin/testing";
import { DateTime } from "effect";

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

export const line = (net: number, tax: number, percent: number, more: Partial<Line> = {}): Line => ({
  description: "Hosting WWW",
  code: "",
  period: { start: day("2026-03-04"), end: day("2026-04-03") },
  net: amount(net),
  category: "S",
  taxes: [{ name: "VAT", rate: Rate.Rate.make(percent * 1000), amount: amount(tax) }],
  ...more,
});

/** What is not taxed, for a reason that the category names. */
export const untaxed = (net: number, category: Line["category"]): Line => ({
  ...line(net, 0, 0, { category }),
  taxes: [],
});

/** 100.00 zloty with 23 % for a company in Kraków. */
export const invoice: Document = {
  ...document,
  number: "FV/2026/03/42",
  currency: { code: Domain.CurrencyCode.make("PLN"), decimals: 2 },
  seller: {
    name: "Przykładowy Hosting sp. z o.o.",
    taxId: "PL 123-456-32-18",
    registration: "KRS 0000123456, Sąd Rejonowy dla m.st. Warszawy",
    address: place("PL", "Warszawa", "00-001", "ul. Przykładowa 5", "lok. 7"),
    email: "faktury@example.pl",
    phone: "+48221234567",
  },
  buyer: {
    name: "Zażółć Gęślą Jaźń S.A.",
    taxId: "PL1111111111",
    isCompany: true,
    address: place("PL", "Kraków", "30-001", "ul. Długa 1"),
    receivesAt: "",
  },
  lines: [line(100_00, 23_00, 23)],
  total: amount(123_00),
  account: { id: "PL61109010140000071219812874", bic: "WBKPPLPP", name: "Przykładowy Hosting sp. z o.o." },
};

export const person: Document["buyer"] = {
  name: "Anna Nowak",
  taxId: "",
  isCompany: false,
  address: place("PL", "Poznań", "61-001", "ul. Biała 52a"),
  receivesAt: "",
};

export const german: Document["buyer"] = {
  name: "Rechen GmbH",
  taxId: "DE123456789",
  isCompany: true,
  address: place("DE", "Berlin", "10117", "Unter den Linden 1"),
  receivesAt: "",
};

/** A note for the invoice, a day later. */
const note = {
  issuedOn: day("2026-03-05"),
  corrects: { number: invoice.number, issuedOn: invoice.issuedOn },
  note: "Rezygnacja z części usługi",
};

export const creditNote: Document = {
  ...invoice,
  ...note,
  kind: "credit_note",
  number: "KOR/2026/03/1",
  dueOn: null,
  lines: [line(40_00, 9_20, 23)],
  total: amount(49_20),
};

export const debitNote: Document = {
  ...invoice,
  ...note,
  kind: "debit_note",
  number: "KOR/2026/03/2",
  note: "Większy transfer niż zafakturowano",
  lines: [line(10_00, 2_30, 23)],
  total: amount(12_30),
};

export const registered = "1234563218-20260304-0123456789AB-AF";

export const now = DateTime.makeUnsafe("2026-03-04T05:06:07Z");

/** What is known when the first document is written, and what is once KSeF has taken that. */
export const unknown: InvoiceSystem.Before = { ...first, now };
export const known: InvoiceSystem.Before = {
  ...unknown,
  taken: [{ document: invoice, registered, memory: null }],
};
