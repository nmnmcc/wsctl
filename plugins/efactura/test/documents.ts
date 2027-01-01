/** Documents of an invented company in Bucharest, as wsctl issues them. */
import { Domain, type InvoiceSystem, Money } from "@nmnmcc/wsctl/plugin";
import { document, first } from "@nmnmcc/wsctl/plugin/testing";
import { DateTime } from "effect";

const { Amount, Rate } = Money;
type Document = InvoiceSystem.Document;
type Line = Document["lines"][number];
type Whole = Domain.Address;

export const amount = (units: number) => Amount.Amount.make(units);
export const day = (text: string) => Domain.CalendarDate.make(text);

export const place = (more: Partial<Whole>): Whole => ({
  country: Domain.CountryCode.make("RO"),
  area: "",
  locality: "",
  district: "",
  postcode: "",
  sortingCode: "",
  lines: ["Str. Exemplului 1"],
  ...more,
});

export const line = (net: number, tax: number, percent: number, more: Partial<Line> = {}): Line => ({
  description: "Găzduire web",
  code: "",
  period: { start: day("2026-03-04"), end: day("2026-04-03") },
  net: amount(net),
  category: "S",
  taxes: [{ name: "TVA", rate: Rate.Rate.make(percent * 1000), amount: amount(tax) }],
  ...more,
});

/** What is not taxed, for a reason that the category names. */
export const untaxed = (net: number, category: Line["category"]): Line => ({
  ...line(net, 0, 0, { category }),
  taxes: [],
});

export const cif = "12345674";

/** 100.00 lei with 21 % for a company in Cluj. */
export const invoice: Document = {
  ...document,
  number: "WS-2026-0042",
  currency: { code: Domain.CurrencyCode.make("RON"), decimals: 2 },
  seller: {
    name: "Exemplu Hosting S.R.L.",
    taxId: "RO 12345674",
    registration: "J40/12345/2020, capital social 200 lei",
    address: place({
      area: "București",
      locality: "București",
      postcode: "030167",
      lines: ["Str. Exemplului 5", "bl. A, ap. 7"],
    }),
    email: "facturi@example.ro",
    phone: "+40212345678",
  },
  buyer: {
    name: "Țesături & Șnururi S.A.",
    taxId: "RO14399840",
    isCompany: true,
    address: place({ area: "Județul Cluj", locality: "Cluj-Napoca", postcode: "400001", lines: ["Bd. Eroilor 12"] }),
    receivesAt: "",
  },
  lines: [line(100_00, 21_00, 21)],
  total: amount(121_00),
  account: { id: "RO49AAAA1B31007593840000", bic: "AAAAROBU", name: "Exemplu Hosting S.R.L." },
};

export const person: Document["buyer"] = {
  name: "Ana Popescu",
  taxId: "",
  isCompany: false,
  address: place({ area: "Iași", locality: "Pașcani", postcode: "705200", lines: ["Str. Teiului 3"] }),
  receivesAt: "",
};

export const abroad = (country: string, taxId: string, isCompany = true): Document["buyer"] => ({
  name: "Rechen GmbH",
  taxId,
  isCompany,
  address: place({
    country: Domain.CountryCode.make(country),
    locality: "Berlin",
    postcode: "10117",
    lines: ["Unter den Linden 1"],
  }),
  receivesAt: "",
});

/** A note for the invoice, a day later. */
const note = {
  issuedOn: day("2026-03-05"),
  corrects: { number: invoice.number, issuedOn: invoice.issuedOn },
  note: "Renunțare la o parte din serviciu",
};

export const creditNote: Document = {
  ...invoice,
  ...note,
  kind: "credit_note",
  number: "CN-2026-0001",
  dueOn: null,
  lines: [line(40_00, 8_40, 21)],
  total: amount(48_40),
};

export const debitNote: Document = {
  ...invoice,
  ...note,
  kind: "debit_note",
  number: "DN-2026-0001",
  note: "Trafic mai mare decât cel facturat",
  lines: [line(10_00, 2_10, 21)],
  total: amount(12_10),
};

export const now = DateTime.makeUnsafe("2026-03-04T05:06:07Z");

/** What is known when the first document is written, and what is once ANAF has taken that. */
export const unknown: InvoiceSystem.Before = { ...first, now };
export const known: InvoiceSystem.Before = {
  ...unknown,
  taken: [{ document: invoice, registered: "5001131297", memory: null }],
};
