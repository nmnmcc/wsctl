import { Answers } from "@nmnmcc/wsctl/plugin";
/** What was offered to somebody, and who brings customers and gets something for that. */
import { Array, String } from "effect";

import { listIn } from "./Asking.ts";

const { dayIn, idIn, isYes, text, yes } = Answers;

/** The stages in which a quote still is one. */
const stages: Readonly<Record<string, string>> = {
  Draft: "draft",
  Delivered: "delivered",
  "On Hold": "on_hold",
  Lost: "lost",
  Dead: "withdrawn",
};

export const isAccepted = (quote: Answers.Entry): boolean => text(quote, "stage") === "Accepted";

/** A quote for somebody who has no account says whom it is for. */
const guestOf = (quote: Answers.Entry, currencies: ReadonlyMap<string, string>) => ({
  guestName: String.trim(`${text(quote, "firstname")} ${text(quote, "lastname")}`) || text(quote, "companyname"),
  guestEmail: text(quote, "email"),
  company: text(quote, "companyname"),
  address1: text(quote, "address1"),
  address2: text(quote, "address2"),
  city: text(quote, "city"),
  area: text(quote, "state"),
  postcode: text(quote, "postcode"),
  country: text(quote, "country"),
  taxId: text(quote, "tax_id"),
  currency: currencies.get(text(quote, "currency")) ?? "",
});

export const quoteOf = (quote: Answers.Entry, currencies: ReadonlyMap<string, string>) => {
  const customer = idIn(quote, "userid");
  return {
    id: text(quote, "id"),
    customer,
    ...(customer === "" ? guestOf(quote, currencies) : {}),
    subject: text(quote, "subject") || "-",
    stage: stages[text(quote, "stage")] ?? "",
    sentOn: dayIn(quote, "datesent"),
    validUntil: dayIn(quote, "validuntil"),
    introduction: text(quote, "proposal"),
    closing: text(quote, "customernotes"),
    notes: text(quote, "adminnotes"),
  };
};

/** What a quote is about. The first line says what it is. */
export const itemsOf = (quote: Answers.Entry) =>
  Array.map(listIn(quote, "items"), (item) => {
    const [description, ...more] = String.split(/\r?\n/)(String.trim(text(item, "description")));
    return {
      quote: text(quote, "id"),
      description: description || "-",
      details: Array.join(more, "\n"),
      quantity: text(item, "quantity"),
      price: text(item, "unitprice"),
      discount: text(item, "discount"),
      taxed: isYes(item, "taxable") ? "yes" : "no",
    };
  });

/** An affiliate. Nobody tells whom they have brought. Without a commission of their own, they get that of all. */
export const affiliateOf = (affiliate: Answers.Entry) => {
  const kind = text(affiliate, "paytype");
  const commission = text(affiliate, "payamount");
  return {
    id: text(affiliate, "id"),
    customer: text(affiliate, "clientid"),
    joinedOn: dayIn(affiliate, "date"),
    commissionRate: kind === "percentage" ? commission : "",
    commissionAmount: kind === "fixedamount" ? commission : "",
    recurring: kind === "" ? "" : yes(!isYes(affiliate, "onetime")) || "no",
    earned: text(affiliate, "balance"),
  };
};
