/** The numbers by which KSeF knows companies and documents. */
import { Domain, type InvoiceSystem } from "@nmnmcc/wsctl/plugin";
import { Array, Number, Option, pipe, Schema, String } from "effect";

const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7];

/** Whether a text is a NIP, the number of whoever pays taxes in Poland. The last of its ten digits checks the others. */
export const isNip = (text: string): boolean =>
  /^[1-9](?:\d[1-9]|[1-9]\d)\d{7}$/.test(text) &&
  Number.sumAll(Array.map(weights, (weight, at) => weight * Number.Number(text[at]))) % 11 === Number.Number(text[9]);

/** The number that KSeF gives an invoice: the NIP of the seller, the day, and a mark of its own. */
export const KsefNumber = Schema.String.check(
  Schema.isPattern(/^[1-9]\d{9}-20\d{6}-[\dA-F]{6}-?[\dA-F]{6}-[\dA-F]{2}$/),
);

/** The prefixes under which companies in the other member states and in Northern Ireland are registered for trade in the Union. */
const prefixes = [
  "XI",
  ...pipe(
    Domain.memberStates,
    Array.filter((country) => country !== "PL"),
    Array.map((country) => (country === "GR" ? "EL" : country)),
  ),
];
const registered = new RegExp(`^(${Array.join(prefixes, "|")})([\\dA-Z+*]{2,12})$`, "u");

const separators = /[^\dA-Z+*]/gu;

/** Without a prefix, as the form wants the number of the seller. */
export const nipIn = (taxId: string): string =>
  pipe(taxId, String.toUpperCase, String.replace(separators, ""), String.replace(/^PL/u, ""));

/** Who buys, by the number for which the form has a place. */
export type Identity =
  | { readonly _tag: "Nip"; readonly nip: string }
  /** Registered in another member state. */
  | { readonly _tag: "Member"; readonly prefix: string; readonly digits: string }
  | { readonly _tag: "Elsewhere"; readonly number: string }
  | { readonly _tag: "None" }
  /** It should be a NIP, and is none. */
  | { readonly _tag: "Mistyped" };

/** What the tax number of a buyer is. A person at an address in Poland may have entered any other number of theirs. */
export const identityOf = ({
  address: { country },
  isCompany,
  taxId,
}: Pick<InvoiceSystem.Document["buyer"], "address" | "isCompany" | "taxId">): Identity => {
  const number = pipe(taxId, String.toUpperCase, String.replace(separators, ""));
  const isEuropean = Array.contains(Domain.memberStates, country) || country === "GB";
  // Elsewhere, a number of another kind may begin with the same letters.
  const member = isEuropean ? Option.getOrNull(String.match(registered)(number)) : null;
  if (number === "") return { _tag: "None" };
  if (member !== null) return { _tag: "Member", prefix: member[1] ?? "", digits: member[2] ?? "" };
  if (/^PL\d/u.test(number) || (country === "PL" && (isCompany || /^\d{10}$/u.test(number)))) {
    const nip = nipIn(number);
    return isNip(nip) ? { _tag: "Nip", nip } : { _tag: "Mistyped" };
  }
  return isCompany ? { _tag: "Elsewhere", number: taxId } : { _tag: "None" };
};
