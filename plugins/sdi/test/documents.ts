/** Documents of a company in Milan, for whoever buys there. */
import { Domain, type InvoiceSystem, Money } from "@nmnmcc/wsctl/plugin";
import { document } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Struct } from "effect";

import type { Seller } from "../src/Invoice.ts";

type Document = InvoiceSystem.Document;
type Line = Document["lines"][number];

export const amount = (cents: number) => Money.Amount.Amount.make(cents);

const at = (country: string, address: Partial<Domain.Address>): Domain.Address => ({
  country: Domain.CountryCode.make(country),
  area: "",
  locality: "",
  district: "",
  postcode: "",
  sortingCode: "",
  lines: ["-"],
  ...address,
});

export const milan = at("IT", { area: "MI", locality: "Milano", postcode: "20121", lines: ["Via Dante 1"] });

/** What is sold for a sum without the taxes, with 22 % unless a line says another rate. */
export const line = (
  net: number,
  { rate = 22_000, ...rest }: Partial<Line> & { readonly rate?: number } = {},
): Line => ({
  description: "Hosting web",
  code: "",
  period: null,
  net: amount(net),
  category: "S",
  taxes: [
    {
      name: "IVA",
      rate: Money.Rate.Rate.make(rate),
      amount: Money.Rate.of(amount(net), Money.Rate.Rate.make(rate)),
    },
  ],
  ...rest,
});

/** With the sum of its lines and their taxes. */
export const withLines = (told: Document, ...lines: Document["lines"]): Document => ({
  ...told,
  lines,
  total: Money.Amount.sumAll(
    Array.flatMap(lines, ({ net, taxes }) => Array.prepend(Array.map(taxes, Struct.get("amount")), net)),
  ),
});

export const company: Document["buyer"] = {
  name: "Rossi & Figli S.r.l.",
  taxId: "IT09876543210",
  isCompany: true,
  address: at("IT", { area: "RM", locality: "Roma", postcode: "00184", lines: ["Via Cavour 7", "Scala B"] }),
  receivesAt: "abc1234",
};

export const person: Document["buyer"] = {
  name: "Ada Verdi",
  taxId: "VRDDAA80A41F205X",
  isCompany: false,
  address: at("IT", { area: "TO", locality: "Torino", postcode: "10121", lines: ["Via Po 3"] }),
  receivesAt: "",
};

export const german: Document["buyer"] = document.buyer;

export const american: Document["buyer"] = {
  name: "Hop & <Sons>",
  taxId: "",
  isCompany: false,
  address: at("US", { area: "WA", locality: "Seattle", postcode: "98104", lines: ["600 4th Ave", "Floor 2"] }),
  receivesAt: "",
};

export const french: Document["buyer"] = {
  name: "Zoé Lefèvre",
  taxId: "",
  isCompany: false,
  address: at("FR", { locality: "Lyon", postcode: "69001", lines: ["1 rue de la République"] }),
  receivesAt: "",
};

export const invoice: Document = withLines(
  {
    ...document,
    seller: {
      ...document.seller,
      name: "Esempio Hosting S.r.l.",
      taxId: "IT01234567890",
      registration: "",
      address: milan,
    },
    buyer: company,
    account: { id: "IT60X0542811101000000123456", bic: "BLOPIT22XXX", name: "Esempio Hosting S.r.l." },
  },
  line(100_00, {
    period: { start: Domain.CalendarDate.make("2026-03-04"), end: Domain.CalendarDate.make("2026-04-03") },
  }),
);

const corrects = { number: invoice.number, issuedOn: invoice.issuedOn };

export const creditNote: Document = {
  ...invoice,
  kind: "credit_note",
  number: "NC-2026-7",
  issuedOn: Domain.CalendarDate.make("2026-03-10"),
  dueOn: null,
  corrects,
  note: "Recesso dal contratto",
};

export const debitNote: Document = {
  ...invoice,
  kind: "debit_note",
  number: "ND-2026-2",
  issuedOn: Domain.CalendarDate.make("2026-03-11"),
  corrects,
};

export const seller: Seller = { fiscalCode: "01234567890", regime: "RF01", isOneStop: false, rea: "" };

/** A document on which no tax stands. */
export const untaxed = (category: "AE" | "E" | "O" | "Z", buyer: Document["buyer"], net = 100_00): Document => ({
  ...withLines(invoice, line(net, { category, taxes: [] })),
  buyer,
  reverseCharge: category === "AE",
});
