/** The contacts of Lexware Office, among which are the customers of wsctl. */
import type { Bookkeeper } from "@nmnmcc/wsctl/plugin";
import { Array, Option, pipe, Predicate, Record, Schema, String, Struct } from "effect";

const Json = Schema.Record(Schema.String, Schema.Json);

/** Somebody in a company, who can have an address of their own. */
const Colleague = Schema.StructWithRest(Schema.Struct({ emailAddress: Schema.optionalKey(Schema.String) }), [Json]);

/** Its lists hold one thing each that can be changed from here, and more if somebody has added that there. */
const Lists = Schema.Record(Schema.String, Schema.Array(Schema.Json));

/** A contact with all that Lexware Office says of it, since what is left out when it is changed is lost. */
export const Contact = Schema.StructWithRest(
  Schema.Struct({
    id: Schema.String,
    version: Schema.Int,
    company: Schema.optionalKey(
      Schema.StructWithRest(
        Schema.Struct({ name: Schema.String, contactPersons: Schema.optionalKey(Schema.Array(Colleague)) }),
        [Json],
      ),
    ),
    person: Schema.optionalKey(
      Schema.StructWithRest(Schema.Struct({ firstName: Schema.optionalKey(Schema.String), lastName: Schema.String }), [
        Json,
      ]),
    ),
    addresses: Schema.optionalKey(Lists),
    emailAddresses: Schema.optionalKey(Lists),
    phoneNumbers: Schema.optionalKey(Lists),
    archived: Schema.optionalKey(Schema.Boolean),
  }),
  [Json],
);
export type Contact = typeof Contact.Type;

/** Lexware Office takes no other numbers of companies than those of the European Union. */
const vatNumber = ({ taxId }: Bookkeeper.Buyer) => {
  const number = pipe(taxId, String.replace(/[^\dA-Za-z]/gu, ""), String.toUpperCase);
  return /^[A-Z]{2}[\dA-Z]{2,12}$/u.test(number) ? { vatRegistrationId: number } : {};
};

const addressOf = (where: NonNullable<Bookkeeper.Buyer["where"]>) => {
  if (where.lines === undefined) return { countryCode: where.country };
  const [street = "", ...others] = where.lines;
  const known = {
    street,
    supplement: Array.join(others, ", "),
    zip: where.postcode,
    city: where.locality,
    countryCode: where.country,
  };
  return Struct.pick(
    known,
    Array.filter(Struct.keys(known), (key) => known[key] !== ""),
  );
};

/** How to reach a buyer, with whatever else is known there of how to. */
const reach = ({ email, phone, where }: Bookkeeper.Buyer, former: Partial<Contact>) => ({
  ...(where !== null && { addresses: { ...former.addresses, billing: [addressOf(where)] } }),
  ...(email !== null && { emailAddresses: { ...former.emailAddresses, business: [email] } }),
  ...(phone !== null && { phoneNumbers: { ...former.phoneNumbers, business: [phone] } }),
});

/** A name is one field here, and Lexware Office asks for nothing but the last one. */
const personOf = ({ name }: Bookkeeper.Buyer) => ({ lastName: name });

/** What makes a new contact of a buyer. */
export const newContact = (buyer: Bookkeeper.Buyer) => ({
  version: 0,
  roles: { customer: {} },
  ...(buyer.company === ""
    ? { person: personOf(buyer) }
    : { company: { name: buyer.company, ...vatNumber(buyer), contactPersons: [personOf(buyer)] } }),
  ...reach(buyer, {}),
});

const nameOf = ({ company, person }: Contact) =>
  company?.name ?? Array.join(Array.filter([person?.firstName, person?.lastName], Predicate.isNotUndefined), " ");

const alike = (text: string) => String.toLowerCase(String.trim(text));

/** Whether a contact stands for a buyer by its name. */
const isNamed = (contact: Contact, { company, name }: Bookkeeper.Buyer) =>
  alike(nameOf(contact)) === alike(company === "" ? name : company);

const addressesOf = ({ company, emailAddresses = {} }: Contact) => [
  ...Array.flatten(Record.values(emailAddresses)),
  ...Array.map(company?.contactPersons ?? [], ({ emailAddress }) => emailAddress),
];

/**
 * The contact that a buyer has already, be it from here or made by hand. Lexware Office also finds addresses that only
 * contain the one that it is asked for, which are those of others.
 */
export const contactOf = (contacts: ReadonlyArray<Contact>, email: string, buyer: Bookkeeper.Buyer) =>
  Array.findFirst(
    contacts,
    (contact) =>
      contact.archived !== true &&
      isNamed(contact, buyer) &&
      Array.some(addressesOf(contact), (one) => Predicate.isString(one) && alike(one) === alike(email)),
  );

/** What of a contact is a list, of which each may have one thing at most when the contact is changed. */
const isSingle = ({ addresses = {}, company, emailAddresses = {}, phoneNumbers = {} }: Contact) =>
  (company?.contactPersons ?? []).length <= 1 &&
  Array.every([addresses, emailAddresses, phoneNumbers], (lists) =>
    Array.every(Record.values(lists), (list) => list.length <= 1),
  );

/**
 * What a contact is to become so that it says what is known of a buyer now. A person does not become a company there nor
 * the other way around, for which there is a new contact, and one with several addresses is changed only there.
 */
export const changed = (contact: Contact, buyer: Bookkeeper.Buyer): Option.Option<Contact> => {
  const { company, person } = contact;
  if (!isSingle(contact)) return Option.some(contact);
  if (buyer.company === "") {
    return person === undefined
      ? Option.none()
      : Option.some({
          ...contact,
          ...(!isNamed(contact, buyer) && { person: personOf(buyer) }),
          ...reach(buyer, contact),
        });
  }
  return company === undefined
    ? Option.none()
    : Option.some({
        ...contact,
        company: { ...company, name: buyer.company, ...vatNumber(buyer) },
        ...reach(buyer, contact),
      });
};
