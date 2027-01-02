/** The contacts of Moneybird, among which are the customers of wsctl. */
import type { Bookkeeper } from "@nmnmcc/wsctl/plugin";
import { Array, Record, Schema } from "effect";

const Told = Schema.NullOr(Schema.String);

/** What wsctl tells of a contact. */
const fields = {
  company_name: Told,
  firstname: Told,
  lastname: Told,
  address1: Told,
  address2: Told,
  zipcode: Told,
  city: Told,
  country: Told,
  phone: Told,
  tax_number: Told,
  send_invoices_to_attention: Told,
  send_invoices_to_email: Told,
};
export const Contact = Schema.Struct({ id: Schema.String, ...fields });
export type Contact = typeof Contact.Type;
/** Some of it, by the names that Moneybird has for it. */
type Wanted = Readonly<Record<string, string | null>>;

/** By what a contact can be told from those that somebody has made there. */
export const numberOf = ({ number }: Bookkeeper.Buyer) => `wsctl-${number}`;

const nothing = (text: string) => (text === "" ? null : text);

const addressOf = (where: NonNullable<Bookkeeper.Buyer["where"]>): Wanted => {
  // Of some nobody knows more than the country.
  if (where.lines === undefined) return { country: where.country };
  const [street = "", ...others] = where.lines;
  return {
    address1: nothing(street),
    address2: nothing(Array.join(others, ", ")),
    zipcode: nothing(where.postcode),
    city: nothing(where.locality),
    country: where.country,
  };
};

/** What a contact is to say of a buyer. What is not known of one who was erased stays as it is. A name is one field here, and two there. */
export const wantedOf = ({ company, email, name, phone, taxId, where }: Bookkeeper.Buyer): Wanted => ({
  company_name: nothing(company),
  firstname: null,
  lastname: company === "" ? name : null,
  send_invoices_to_attention: company === "" ? null : nothing(name),
  tax_number: nothing(taxId),
  ...(where !== null && addressOf(where)),
  ...(phone !== null && { phone }),
  ...(email !== null && { send_invoices_to_email: email }),
});

/** What of it is not so yet. */
export const changesOf = (contact: Contact, wanted: Wanted): Wanted => {
  const now: Readonly<Record<string, string | null>> = contact;
  return Record.filter(wanted, (value, key) => (now[key] ?? null) !== value);
};
