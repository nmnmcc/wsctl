/**
 * The people of a domain. Openprovider keeps them as customers with a handle,
 * which any number of domains may have, and wants their addresses and telephone
 * numbers in parts.
 */
import { Domain, Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, Equal, HashSet, Option, pipe, Record, Schema, String, Struct } from "effect";

import { number } from "./attributes.ts";

/** What may be missing, or be there as nothing. */
export const maybe = <S extends Schema.Constraint>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));

/** Yes or no, which may be written as a number. */
export const Flag = maybe(Schema.Union([Schema.Boolean, Schema.Literals([0, 1])]));
export const isYes = (flag: typeof Flag.Type | undefined): boolean => flag === true || flag === 1;

const Data = Schema.Record(Schema.String, Schema.Unknown);

export const Customer = Schema.Struct({
  handle: Schema.NonEmptyString,
  is_deleted: Flag,
  name: Schema.Struct({ first_name: maybe(Schema.String), last_name: maybe(Schema.String) }),
  company_name: maybe(Schema.String),
  email: maybe(Schema.String),
  phone: maybe(
    Schema.Struct({
      country_code: maybe(Schema.String),
      area_code: maybe(Schema.String),
      subscriber_number: maybe(Schema.String),
    }),
  ),
  address: maybe(
    Schema.Struct({
      street: maybe(Schema.String),
      number: maybe(Schema.String),
      suffix: maybe(Schema.String),
      zipcode: maybe(Schema.String),
      city: maybe(Schema.String),
      state: maybe(Schema.String),
      country: maybe(Schema.String),
    }),
  ),
  vat: maybe(Schema.String),
  additional_data: maybe(Data),
  extension_additional_data: maybe(Schema.Array(Schema.Struct({ name: Schema.String, data: maybe(Data) }))),
});
export type Customer = typeof Customer.Type;

/** What the registry of .es calls the provinces, by the codes of them. */
const provinces: Readonly<Record<string, string>> = {
  A: "ALICANTE",
  AB: "ALBACETE",
  AL: "ALMERIA",
  AV: "AVILA",
  B: "BARCELONA",
  BA: "BADAJOZ",
  BI: "BIZKAIA",
  BU: "BURGOS",
  C: "CORUÑA, A",
  CA: "CADIZ",
  CC: "CACERES",
  CE: "CEUTA",
  CO: "CORDOBA",
  CR: "CIUDAD REAL",
  CS: "CASTELLON",
  CU: "CUENCA",
  GC: "PALMAS, LAS",
  GI: "GIRONA",
  GR: "GRANADA",
  GU: "GUADALAJARA",
  H: "HUELVA",
  HU: "HUESCA",
  J: "JAEN",
  L: "LLEIDA",
  LE: "LEON",
  LO: "RIOJA, LA",
  LU: "LUGO",
  M: "MADRID",
  MA: "MALAGA",
  ML: "MELILLA",
  MU: "MURCIA",
  NA: "NAVARRA",
  O: "ASTURIAS",
  OR: "OURENSE",
  P: "PALENCIA",
  PM: "ILLES BALEARS",
  PO: "PONTEVEDRA",
  S: "CANTABRIA",
  SA: "SALAMANCA",
  SE: "SEVILLA",
  SG: "SEGOVIA",
  SO: "SORIA",
  SS: "GIPUZKOA",
  T: "TARRAGONA",
  TE: "TERUEL",
  TF: "SANTA CRUZ DE TENERIFE",
  TO: "TOLEDO",
  V: "VALENCIA",
  VA: "VALLADOLID",
  VI: "ARABA",
  Z: "ZARAGOZA",
  ZA: "ZAMORA",
};

/** The state of an address, in the words that Openprovider checks. */
const stateOf = ({ address }: Registrar.Registrant, state: string): string => {
  const { area, country } = address;
  // It knows the counties of the United Kingdom by codes only, and an address there does not name one.
  if (country === "GB") return "";
  if (country === "IE") return area === "" ? "" : `IE-${area}`;
  return country === "ES" ? (provinces[area] ?? state) : state;
};

const areaOf = (country: string, state: string): string => {
  if (country === "IE") return String.replace(/^IE-/, "")(state);
  return pipe(
    Record.toEntries(country === "ES" ? provinces : {}),
    Array.findFirst(([, called]) => called === String.toUpperCase(state)),
    Option.match({ onNone: () => state, onSome: ([code]) => code }),
  );
};

/** What Openprovider wants before the postcodes of some countries, where people do not write it. */
const beforePostcode: Readonly<Record<string, string>> = { AT: "A-", CY: "CY-", LT: "LT-", LU: "L-", SK: "SK-" };
/** The countries whose postcodes it takes with a space after three digits only. */
const inTwoParts = HashSet.make("CZ", "SE", "SK");

const withoutSign = (country: string, postcode: string): string => {
  const sign = beforePostcode[country] ?? "";
  return String.startsWith(sign)(postcode) ? String.slice(sign.length)(postcode) : postcode;
};
const zipcodeOf = (country: string, postcode: string): string => {
  const plain = withoutSign(country, postcode);
  const parted = HashSet.has(inTwoParts, country) ? String.replace(/^(\d{3})(\d{2})$/, "$1 $2")(plain) : plain;
  return `${beforePostcode[country] ?? ""}${parted}`;
};

/** Countries in which the number of a house stands before the name of the street. */
const numberFirst = HashSet.make("AU", "CA", "FR", "GB", "HK", "IE", "IN", "LU", "MY", "NZ", "PH", "SG", "US", "ZA");
/** Stands for a house without a number, as every address has to have one. */
const noNumber = "0";

/** A house with its number before or behind the street. What may follow that is a letter or another number. */
const before = /^(?<house>\d+)(?<more>[a-z]|[-/]\d+[a-z]?)?,?\s+(?<street>.+)$/i;
const behind = /^(?<street>.*[^\s,]),?\s+(?<house>\d+)\s?(?<more>[a-z]|[-/]\d+[a-z]?)?$/i;
const added = /^(?<more>[a-z]|[-/]\d+[a-z]?)(?:\s+(?<others>.*))?$/i;

/** The first line of an address in parts. Commas are not taken in the last one. */
const houseOf = (line: string, others: string) => {
  const { house = noNumber, more = "", street = line } = (before.exec(line) ?? behind.exec(line))?.groups ?? {};
  const suffix = pipe([more, others], Array.join(" "), String.replaceAll(/[\s,]+/g, " "), String.trim);
  return { street, number: house, suffix };
};

/** The lines that were taken apart. */
const linesOf = (country: string, { number: house, street, suffix }: ReturnType<typeof houseOf>) => {
  if (house === "" || house === noNumber) return { street, streetMore: suffix };
  const { more = "", others = "" } = added.exec(suffix)?.groups ?? { others: suffix };
  const whole = `${house}${more}`;
  return {
    street: HashSet.has(numberFirst, country) ? `${whole} ${street}` : `${street} ${whole}`,
    streetMore: others,
  };
};

/** Somebody in the fields of Openprovider. */
const fieldsOf = (registrant: Registrar.Registrant) => {
  const contact = Registrar.contactOf(registrant);
  const { callingCode, national } = Domain.Phone.split(registrant.phone);
  return {
    first_name: contact.givenName,
    last_name: contact.familyName,
    company_name: contact.organization,
    email: contact.email,
    country_code: `+${callingCode}`,
    national,
    ...houseOf(contact.street, contact.streetMore),
    zipcode: zipcodeOf(contact.country, contact.postcode),
    city: contact.city,
    state: stateOf(registrant, contact.state),
    country: contact.country,
  };
};
type Fields = Readonly<Record<keyof ReturnType<typeof fieldsOf>, string>>;

const fieldsIn = ({ address, company_name, email, name, phone }: Customer): Fields => ({
  first_name: name.first_name ?? "",
  last_name: name.last_name ?? "",
  company_name: company_name ?? "",
  email: email ?? "",
  country_code: phone?.country_code ?? "",
  national: `${phone?.area_code ?? ""}${phone?.subscriber_number ?? ""}`,
  street: address?.street ?? "",
  number: address?.number ?? "",
  suffix: address?.suffix ?? "",
  zipcode: address?.zipcode ?? "",
  city: address?.city ?? "",
  state: address?.state ?? "",
  country: address?.country ?? "",
});

/** A customer in the form of wsctl. */
export const personOf = (customer: Customer) => {
  const fields = fieldsIn(customer);
  const { country } = fields;
  return Registrar.recordedOf({
    givenName: fields.first_name,
    familyName: fields.last_name,
    organization: fields.company_name,
    email: fields.email,
    phone: `${fields.country_code}${fields.national}`,
    ...linesOf(country, fields),
    city: fields.city,
    state: areaOf(country, fields.state),
    postcode: withoutSign(country, fields.zipcode),
    country,
  });
};

/** What a registry is told of somebody beside the rest, by its path in the customer. */
type Told = Readonly<Record<string, string>>;

/** Somebody who shall be a contact of a domain. */
export interface Wanted {
  readonly fields: Fields;
  readonly told: Told;
}

/** Those whose names begin with something, without it. */
const within = <A>(all: Readonly<Record<string, A>>, start: string): Readonly<Record<string, A>> =>
  Record.mapKeys(
    Record.filter(all, (_, path) => String.startsWith(start)(path)),
    String.slice(start.length),
  );
const under = (start: string, all: Readonly<Record<string, unknown>>) => Record.mapKeys(all, (key) => `${start}${key}`);

const general = "additional_data.";
const special = "extension_additional_data.";

/** What a customer was told of, as far as it matters to an extension. */
const toldIn = (customer: Customer, extension: string): Readonly<Record<string, unknown>> => ({
  vat: customer.vat,
  ...under(general, customer.additional_data ?? {}),
  ...under(
    special,
    pipe(
      customer.extension_additional_data ?? [],
      Array.findFirst(({ name }) => name === extension),
      Option.match({ onNone: () => ({}), onSome: ({ data }) => data ?? {} }),
    ),
  ),
});

/** Whether everything that has to be told is there already. */
export const isTold = (told: Told, known: Readonly<Record<string, unknown>>): boolean =>
  Record.every(told, (value, path) => known[path] === value);

/** Whether a customer is somebody, whatever capitals it is written with, and was told what has to be told. */
export const isOne =
  ({ fields, told }: Wanted, extension: string) =>
  (customer: Customer): boolean => {
    const plain = Record.map((text: string) => String.toLowerCase(String.trim(text)));
    return Equal.equals(plain(fieldsIn(customer)), plain(fields)) && isTold(told, toldIn(customer, extension));
  };

const filled = (fields: Readonly<Record<string, string>>): Readonly<Record<string, string>> =>
  Record.filter(fields, String.isNonEmpty);

/** A new customer. */
export const customerOf = ({ fields, told }: Wanted, extension: string) => {
  const additional = within(told, general);
  const ofExtension = within(told, special);
  return {
    name: {
      initials: String.toUpperCase(String.takeLeft(1)(fields.first_name)),
      ...Struct.pick(fields, ["first_name", "last_name"]),
    },
    ...filled(Struct.pick(fields, ["company_name", "email"])),
    // The whole number is what registries are told, so it does not matter where the code of the area ends.
    phone: {
      country_code: fields.country_code,
      area_code: String.takeLeft(3)(fields.national),
      subscriber_number: String.slice(3)(fields.national),
    },
    address: filled(Struct.pick(fields, ["street", "number", "suffix", "zipcode", "city", "state", "country"])),
    ...filled(Record.filter(told, (_, path) => path === "vat")),
    ...(Record.isEmptyReadonlyRecord(additional) ? {} : { additional_data: additional }),
    ...(Record.isEmptyReadonlyRecord(ofExtension)
      ? {}
      : { extension_additional_data: [{ name: extension, data: ofExtension }] }),
  };
};

/** Individuals of whom the registry of .ca wants one contact in every role. */
const alone = ["CCT", "RES"];

/** Who is in each role, as the registry of a name takes them. */
const inRoles = (
  name: Domain.HostName,
  { contacts, fields }: Pick<Registrar.Transfer, "contacts" | "fields">,
): Readonly<Record<Registrar.Role, Registrar.Registrant>> => {
  const { admin, registrant } = contacts;
  const end = Array.lastNonEmpty(String.split(".")(name));
  const legalType = pipe(
    Record.toEntries(fields),
    Array.findFirst(([key]) => key === Registrar.Fields.caLegalType.key),
    Option.match({ onNone: () => "", onSome: ([, value]) => `${value}` }),
  );
  if (end === "it" || (end === "ca" && Array.contains(alone, legalType))) {
    return { registrant, admin: registrant, tech: registrant, billing: registrant };
  }
  if (end === "es") {
    // Only individuals look after a domain of .es, and the number of one of them is asked.
    const person = { ...admin, organization: "" };
    return { registrant, admin: person, tech: person, billing: person };
  }
  return contacts;
};

/** The number of a company has another name than that of an individual. */
const named = (told: Told, organization: string): Told => {
  const { [number]: known, ...others } = told;
  const called = organization === "" ? "social_security_number" : "company_registration_number";
  return known === undefined ? others : { ...others, [`${special}${called}`]: known };
};

const ofRegistrant = "customer.";
const ofOthers = "admin.";

/** What is told of a domain and not of its contacts. */
export const ofDomain = (answers: Told): Told =>
  Record.filter(answers, (_, path) => !Array.some([ofRegistrant, ofOthers], (start) => String.startsWith(start)(path)));

/** Who a registry shall know in each role, as it wants to be told of them. */
export const wantedFor = (
  name: Domain.HostName,
  registration: Pick<Registrar.Transfer, "contacts" | "fields">,
  answers: Told,
): Readonly<Record<Registrar.Role, Wanted>> => {
  const people = inRoles(name, registration);
  return Record.map(people, (person, role) => {
    // Whoever has the domain and looks after it as well is one contact.
    const isRegistrant = role === "registrant" || Equal.equals(person, people.registrant);
    const told = within(answers, isRegistrant ? ofRegistrant : ofOthers);
    return { fields: fieldsOf(person), told: named(told, person.organization) };
  });
};
