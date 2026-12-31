/** Documents of an invented company in Lyon, as wsctl issues them. */
import { Domain, type InvoiceSystem, Money } from "@nmnmcc/wsctl/plugin";
import { document, first } from "@nmnmcc/wsctl/plugin/testing";

const { Amount, Rate } = Money;
type Document = InvoiceSystem.Document;
type Line = Document["lines"][number];

export const amount = (units: number) => Amount.Amount.make(units);
export const day = (text: string) => Domain.CalendarDate.make(text);
export const currency = (code: string, decimals = 2) => ({ code: Domain.CurrencyCode.make(code), decimals });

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
  description: "Hébergement web",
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

/** 100.00 euros with 20 % for a company in Nantes. */
export const invoice: Document = {
  ...document,
  number: "F-2026/0042",
  seller: {
    name: "Hébergement Exemple SARL",
    taxId: "FR 76 246 813 579",
    registration: "SARL au capital de 10 000 €, RCS Lyon 246 813 579",
    address: place("FR", "Lyon", "69002", "5 rue de la République"),
    email: "factures@example.fr",
    phone: "+33472000000",
  },
  buyer: {
    name: "Ça et là SAS",
    taxId: "FR32123456789",
    isCompany: true,
    address: place("FR", "Nantes", "44000", "1 quai de la Fosse", "Bâtiment B"),
    receivesAt: "",
  },
  lines: [line(100_00, 20_00, 20)],
  total: amount(120_00),
  account: { id: "FR14 2004 1010 0505 0001 3M02 606", bic: "PSSTFRPPLYO", name: "Hébergement Exemple SARL" },
};

export const person: Document["buyer"] = {
  name: "Anne Martin",
  taxId: "",
  isCompany: false,
  address: place("FR", "Lille", "59000", "12 rue Nationale"),
  receivesAt: "",
};

export const german: Document["buyer"] = {
  name: "Rechen GmbH",
  taxId: "DE123456789",
  isCompany: true,
  address: place("DE", "Berlin", "10117", "Unter den Linden 1"),
  receivesAt: "",
};

export const american: Document["buyer"] = {
  name: "Example Inc.",
  taxId: "12-3456789",
  isCompany: true,
  address: { ...place("US", "Portland", "97204", "1000 SW Broadway"), area: "OR" },
  receivesAt: "",
};

/** The same with nothing taxed, for a reason that the category names. */
export const free = (category: Line["category"], more: Partial<Document> = {}): Document => ({
  ...invoice,
  lines: [untaxed(100_00, category)],
  total: amount(100_00),
  ...more,
});

/** A note for the invoice, a day later. */
const note = {
  issuedOn: day("2026-03-05"),
  corrects: { number: invoice.number, issuedOn: invoice.issuedOn },
};

export const creditNote: Document = {
  ...invoice,
  ...note,
  kind: "credit_note",
  number: "A-2026/0003",
  note: "Résiliation d’une partie du service",
  dueOn: null,
  lines: [line(40_00, 8_00, 20)],
  total: amount(48_00),
};

export const debitNote: Document = {
  ...invoice,
  ...note,
  kind: "debit_note",
  number: "D-2026/0001",
  note: "Trafic supplémentaire",
  lines: [line(10_00, 2_00, 20)],
  total: amount(12_00),
};

/** What is known when a document is written, and what is once the platform has taken the invoice. */
export const unknown: InvoiceSystem.Before = first;
export const known: InvoiceSystem.Before = {
  ...unknown,
  taken: [{ document: invoice, registered: "flow-1", memory: { rule: "B2B" } }],
};

/** What staff have entered for the company. */
export const settings = {
  flows: "https://api.flow.example/acme/flow-service/",
  tokens: "https://auth.example/realms/acme/token",
  clientId: "wsctl",
  clientSecret: "s3cret",
  organization: "",
  address: "",
  vat: "payments",
  penalties: "Pénalités de retard au taux de 12 % par an",
  recovery: "Indemnité forfaitaire de 40 € pour frais de recouvrement",
  discount: "Pas d’escompte pour paiement anticipé",
  reported: true,
};
