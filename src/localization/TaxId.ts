/** The numbers under which tax authorities know people and companies. */
import { Option, Record, String } from "effect";

import type { Party } from "#domain/Party";
import { read } from "#domain/TaxId";

import type { Messages } from "./Messages.ts";

const isOfIssuer = /^T\d{13}$/u;

/** What everyone in a country calls the number, which is not translated, and how it is written there. */
const names: Readonly<Record<string, { readonly label: string; readonly hint: string }>> = {
  AU: { label: "ABN", hint: "51 824 753 556" },
  CH: { label: "UID", hint: "CHE-123.456.788 MWST" },
  IN: { label: "GSTIN", hint: "29ABCDE1234F1ZW" },
  NO: { label: "Org.nr.", hint: "123 456 785 MVA" },
  NZ: { label: "GST number", hint: "49-091-850" },
};

/** A tax number with its name, which depends on where it is from. */
export const taxIdOf = (
  { country, taxId }: Pick<Party, "country" | "taxId">,
  { document }: Pick<Messages, "document">,
): { readonly label: string; readonly value: string } => {
  const number = Option.getOrUndefined(read(taxId, country));
  // Brazil has one name for that of a company and one for that of a person.
  if (number?.country === "BR") return { label: number.digits.length === 11 ? "CPF" : "CNPJ", value: taxId };
  const name = Option.getOrUndefined(Record.get(names, number?.country ?? ""));
  if (name !== undefined) return { label: name.label, value: taxId };
  const isRegistration = country === "JP" && isOfIssuer.test(String.replace(/[^\dA-Z]/gu, "")(taxId));
  return {
    label: document.taxId[isRegistration ? "registration" : number === undefined ? "other" : "vat"],
    value: taxId,
  };
};

/** What a field for it is called, and what it says of it, by the names that everyone in the country knows. */
export const taxIdField = <Usual extends { readonly label: string }>(
  country: string | undefined,
  usual: Usual,
): Usual | { readonly label: string } =>
  country === "BR" ? { label: "CPF / CNPJ" } : Option.getOrElse(Record.get(names, country ?? ""), () => usual);

/** The same in one line. */
export const taxIdLine = (party: Pick<Party, "country" | "taxId">, messages: Pick<Messages, "document">): string => {
  const { label, value } = taxIdOf(party, messages);
  return messages.document.field(label, value);
};
