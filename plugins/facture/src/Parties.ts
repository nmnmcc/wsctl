/**
 * Who sells and who buys, as the reform in France sees them. A company there is known by its SIREN and gets its invoices
 * at an address of the directory, which begins with that. Of all other sales the state wants only reports.
 */
import { Domain, Failure, type InvoiceSystem } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, String } from "effect";

type Buyer = InvoiceSystem.Document["buyer"];

/** Where something is sold, as the VAT of France sees it. */
export type Place = "france" | "union" | "outside";

/** The parts of France overseas where its VAT holds, by the codes that they have of their own. */
const overseas = ["GP", "MQ", "RE"];

/** The postcodes of what belongs to France, but is a place of export for its VAT, such as Mayotte. */
const exempt = /^(?:97[356]|97133|97150|98[4678])/u;

export const placeOf = (address: Buyer["address"]): Place => {
  const { country } = address;
  if (country === "FR" || Array.contains(overseas, country))
    return address.lines !== undefined && exempt.test(address.postcode) ? "outside" : "france";
  return Array.contains(Domain.memberStates, country) ? "union" : "outside";
};

/** A number without what people write between its letters and digits. */
const bare = (taxId: string) => String.replace(/[^\dA-Z+*]/gu, "")(String.toUpperCase(taxId));

/** The SIREN of a company in France, which is a part of its VAT number and of the SIRET of each of its places. */
export const sirenIn = (taxId: string): string | null => {
  const [, siren, long] = /^(?:(?:FR[\dA-Z]{2})?(\d{9})|(\d{9})\d{5})$/u.exec(bare(taxId)) ?? [];
  return siren ?? long ?? null;
};

/** The VAT number of a company in France. */
export const ownVatIdIn = (taxId: string): string | null => /^FR[\dA-Z]{2}\d{9}$/u.exec(bare(taxId))?.[0] ?? null;

/** Whether VAT numbers of the European Union begin so. Those of Greece have letters of their own. */
const isPrefix = (letters: string) =>
  letters === "EL" || Array.some(Domain.memberStates, (country) => country === letters);

const vatIdIn = (taxId: string): string | null => {
  const number = bare(taxId);
  return /^[A-Z]{2}[\dA-Z+*]{2,12}$/u.test(number) && isPrefix(String.slice(0, 2)(number)) ? number : null;
};

/** An address in the French directory. */
const directory = "0225";
/** An address of email, in the same list. */
const email = "EM";

/** The letters and signs that the directory knows, and the length of the longest address. */
export const isInDirectory = (address: string) => /^[\w+.-]{1,125}$/u.test(address);

/** Whom the platform hands the file to. */
export interface Endpoint {
  readonly scheme: typeof directory | typeof email;
  readonly value: string;
}

export const endpointAt = (address: string): Endpoint => ({ scheme: directory, value: address });

/** Whoever buys, and what the sale is for the reform. */
export interface Party {
  /** Between companies in France, to a company elsewhere, or to a private person in France or elsewhere. */
  readonly sale: "B2B" | "B2BINT" | "B2C" | "B2CINT";
  readonly place: Place;
  readonly siren: string | null;
  readonly vatId: string | null;
  readonly endpoint: Endpoint;
}

/** Somebody who has told an address of email gets it named, and in place of any other stands one that nobody reads. */
const mailboxOf = ({ receivesAt }: Buyer, { email: own }: InvoiceSystem.Document["seller"]): Endpoint => {
  const isMailbox = /^[!-?A-~]{1,60}@[!-?A-~]{1,60}$/u.test(receivesAt);
  const [, host = "nowhere.invalid"] = /@([!-?A-~]+)$/u.exec(own) ?? [];
  return { scheme: email, value: isMailbox ? receivesAt : `noreply@${host}` };
};

/** Tells whom a document is for, or says what lacks to hand it to a company in France. */
export const partyIn = Effect.fnUntraced(function* ({ buyer, seller }: InvoiceSystem.Document) {
  const { address, isCompany, receivesAt, taxId } = buyer;
  const place = placeOf(address);
  const vatId = place === "outside" ? null : vatIdIn(taxId);
  const elsewhere = { place, siren: null, vatId, endpoint: mailboxOf(buyer, seller) };
  if (place !== "france")
    return {
      ...elsewhere,
      sale: isCompany || vatId !== null ? "B2BINT" : "B2CINT",
    } satisfies Party;

  const told = String.replace(/^0225:/u, "")(String.trim(receivesAt));
  const siren = sirenIn(taxId) ?? /^\d{9}/u.exec(told)?.[0] ?? null;
  if (siren === null) {
    if (!isCompany) return { ...elsewhere, sale: "B2C" } satisfies Party;
    return yield* Failure.refused(
      "The buyer is a company in France, and no SIREN of it is known. Enter the address that it has in the directory of the platforms, which begins with the SIREN, as the address at the national invoice system of the customer. Then try again.",
    );
  }
  const value = told === "" ? siren : told;
  if (!String.startsWith(siren)(value) || !isInDirectory(value))
    return yield* Failure.refused(
      `The buyer has the SIREN ${siren}, and the address ${value} at the national invoice system is none that the directory of the platforms can have for it. Such an address begins with the SIREN and has only letters, digits and the signs - _ + and the full stop. Correct it, or leave it empty for the SIREN alone, and try again.`,
    );
  return { sale: "B2B", place, siren, vatId, endpoint: endpointAt(value) } satisfies Party;
});
