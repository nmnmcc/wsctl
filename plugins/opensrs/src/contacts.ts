/** The people of a domain, as OpenSRS knows them. */
import { type Domain, Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, Equal, Schema, String, Struct } from "effect";

import { endOf, ofOthers, ofRegistrant } from "./attributes.ts";

const { toldOf } = Registrar.Attributes;

const maybeMissing = Schema.optionalKey(Schema.String);
/** What is known of somebody. Whether they agreed to be one of the contacts is told of a registrant only. */
export const Person = Schema.Struct({
  first_name: maybeMissing,
  last_name: maybeMissing,
  org_name: maybeMissing,
  email: maybeMissing,
  phone: maybeMissing,
  address1: maybeMissing,
  address2: maybeMissing,
  address3: maybeMissing,
  city: maybeMissing,
  state: maybeMissing,
  postal_code: maybeMissing,
  country: maybeMissing,
  lang: maybeMissing,
  country_of_citizenship: maybeMissing,
  es_id_type: maybeMissing,
  es_id_number: maybeMissing,
  entity_type: maybeMissing,
  nationality_code: maybeMissing,
  reg_code: maybeMissing,
});
export type Person = typeof Person.Type;

/** What OpenSRS calls the roles of contacts. */
export const roleNames = {
  registrant: "owner",
  admin: "admin",
  tech: "tech",
  billing: "billing",
} as const satisfies Record<Registrar.Role, string>;

/** Registries that take an organization for what says that somebody is none, so that an individual has to have none. */
const tellsIndividuals = ["ca", "de", "es", "eu"];

/** The organization of somebody who has none. Most registries demand one. */
const fillerOf = (givenName: string, familyName: string): string =>
  Array.join(Array.dedupe([givenName, familyName]), " ");

/** Registries that want a language, and which one they get if nobody has chosen any. */
const languages: Readonly<Record<string, string>> = { be: "en", ca: "EN", eu: "en" };

const personOf = (name: Domain.HostName, registrant: Registrar.Registrant) => {
  const contact = Registrar.contactOf(registrant);
  const end = endOf(name);
  return {
    first_name: contact.givenName,
    last_name: contact.familyName,
    org_name:
      contact.organization ||
      (Array.contains(tellsIndividuals, end) ? "" : fillerOf(contact.givenName, contact.familyName)),
    email: contact.email,
    phone: contact.phone,
    address1: contact.street,
    address2: contact.streetMore,
    city: contact.city,
    state: contact.state,
    postal_code: end === "nl" ? String.replaceAll(" ", "")(contact.postcode) : contact.postcode,
    country: contact.country,
  };
};

/** Everybody as OpenSRS shall know them, with what the registry asks of them. */
export const peopleOf = ({
  contacts,
  fields,
  name,
}: Pick<Registrar.Transfer, "contacts" | "fields" | "name">): Readonly<Record<Registrar.Role, Person>> => {
  const lang = languages[endOf(name)];
  const language = lang === undefined ? {} : { lang };
  const ofOther = (role: Registrar.Role) => ({
    ...personOf(name, contacts[role]),
    ...language,
    ...toldOf(ofOthers, name, fields),
  });
  // Only individuals look after a domain of .es, and the number of one of them is asked.
  const admin = { ...ofOther("admin"), org_name: "" };
  return {
    registrant: { ...personOf(name, contacts.registrant), ...language, ...toldOf(ofRegistrant, name, fields) },
    ...(endOf(name) === "es"
      ? { admin, tech: admin, billing: admin }
      : { admin: ofOther("admin"), tech: ofOther("tech"), billing: ofOther("billing") }),
  };
};

/** The roles that a registry knows. What is told of others is ignored. */
export const rolesOf = (name: Domain.HostName): ReadonlyArray<Registrar.Role> =>
  Array.contains(["be", "eu"], endOf(name)) ? ["registrant", "tech"] : Struct.keys(roleNames);

const digitsOf = String.replaceAll(/\D/g, "");
/** A number without that of a telephone behind it. */
const withoutExtension = String.replace(/x\d*$/i, "");

/** Whether somebody is there as they shall be. Telephone numbers may have other signs between their digits. */
export const isSame = (present: Person, wanted: Person): boolean =>
  Array.every(Struct.keys(wanted), (field) => {
    const { [field]: known = "" } = present;
    const { [field]: value = "" } = wanted;
    return field === "phone" ? digitsOf(known) === digitsOf(value) : known === value;
  });

/** Whether both are the same person or organization, however it is written. */
export const isOne = (present: Person, wanted: Person): boolean => {
  const identityOf = (person: Person) =>
    Array.map([person.first_name, person.last_name, person.org_name], (text = "") =>
      String.toLowerCase(String.trim(text)),
    );
  return Equal.equals(identityOf(present), identityOf(wanted));
};

/** Somebody in the form of wsctl, without what was only filled in. */
export const recordedOf = (person: Person) => {
  const of = (field: keyof Person): string => person[field] ?? "";
  const organization = of("org_name");
  return Registrar.recordedOf({
    givenName: of("first_name"),
    familyName: of("last_name"),
    organization: organization === fillerOf(of("first_name"), of("last_name")) ? "" : organization,
    email: of("email"),
    phone: withoutExtension(of("phone")),
    street: of("address1"),
    streetMore: Array.join(Array.filter([of("address2"), of("address3")], String.isNonEmpty), ", "),
    city: of("city"),
    state: of("state"),
    postcode: of("postal_code"),
    country: of("country"),
  });
};
