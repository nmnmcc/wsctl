/**
 * The people of a domain. Most registries take the contacts of one kind, but
 * those of some countries want one of their own, which is told more.
 */
import { Domain, Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, Equal, HashSet, Option, Record, Schema, String, Struct, Tuple } from "effect";

import { ofAdmin, ofRegistrant } from "./attributes.ts";

const { toldOf } = Registrar.Attributes;

/** The kinds by the last part of an extension. */
const kinds: Readonly<Record<string, string>> = {
  ca: "CaContact",
  cl: "ClContact",
  cn: "CnContact",
  co: "CoContact",
  de: "DeContact",
  es: "EsContact",
  eu: "EuContact",
  fr: "FrContact",
  mx: "MxContact",
  nl: "NlContact",
  nyc: "NycContact",
  ru: "RuContact",
  uk: "UkContact",
};
/** Extensions that look like those of a country and belong to somebody else. */
const elsewhere = HashSet.make("com.de");

export const kindOf = (name: Domain.HostName, role: Registrar.Role): string => {
  const [, extension] = Registrar.split(name);
  const end = Array.lastNonEmpty(String.split(".")(extension));
  if (end === "br") return role === "registrant" ? "BrOrgContact" : "BrContact";
  return HashSet.has(elsewhere, extension) ? "Contact" : (kinds[end] ?? "Contact");
};

/** What the registry of .es calls the provinces, by the codes of them. */
const provinces: Readonly<Record<string, string>> = {
  A: "Alicante",
  AB: "Albacete",
  AL: "Almeria",
  AV: "Avila",
  B: "Barcelona",
  BA: "Badajoz",
  BI: "Bizkaia",
  BU: "Burgos",
  C: "Coruña, A",
  CA: "Cadiz",
  CC: "Caceres",
  CE: "Ceuta",
  CO: "Cordoba",
  CR: "Ciudad Real",
  CS: "Castellon",
  CU: "Cuenca",
  GC: "Palmas, Las",
  GI: "Girona",
  GR: "Granada",
  GU: "Guadalajara",
  H: "Huelva",
  HU: "Huesca",
  J: "Jaen",
  L: "Lleida",
  LE: "Leon",
  LO: "Rioja, La",
  LU: "Lugo",
  M: "Madrid",
  MA: "Malaga",
  ML: "Melilla",
  MU: "Murcia",
  NA: "Navarra",
  O: "Asturias",
  OR: "Ourense",
  P: "Palencia",
  PM: "Illes Balears",
  PO: "Pontevedra",
  S: "Cantabria",
  SA: "Salamanca",
  SE: "Sevilla",
  SG: "Segovia",
  SO: "Soria",
  SS: "Gipuzkoa",
  T: "Tarragona",
  TE: "Teruel",
  TF: "Santa Cruz de Tenerife",
  TO: "Toledo",
  V: "Valencia",
  VA: "Valladolid",
  VI: "Araba",
  Z: "Zaragoza",
  ZA: "Zamora",
};

/** Text that may be written as a number, such as a telephone number. */
const maybeMissing = Schema.optionalKey(Schema.Union([Schema.String, Schema.Finite]));
export const Person = Schema.Struct({
  name: maybeMissing,
  company: maybeMissing,
  emailaddr: maybeMissing,
  address1: maybeMissing,
  address2: maybeMissing,
  city: maybeMissing,
  state: maybeMissing,
  country: maybeMissing,
  zip: maybeMissing,
  telnocc: maybeMissing,
  telno: maybeMissing,
});

const noCompany = "N/A";

/** A contact in the parameters of LogicBoxes. */
const fieldsOf = (registrant: Registrar.Registrant) => {
  const contact = Registrar.contactOf(registrant);
  const { callingCode, national } = Domain.Phone.split(registrant.phone);
  return {
    name: Domain.nameOf(registrant),
    company: contact.organization || noCompany,
    email: contact.email,
    "address-line-1": contact.street,
    "address-line-2": contact.streetMore,
    city: contact.city,
    state: contact.state,
    country: contact.country,
    zipcode: contact.postcode,
    "phone-cc": callingCode,
    phone: national,
  };
};
type Fields = Readonly<Record<keyof ReturnType<typeof fieldsOf>, string>>;

/** The same fields have other names when they come back. */
export const fieldsIn = (person: typeof Person.Type): Fields => {
  const of = (field: keyof typeof person) => `${person[field] ?? ""}`;
  return {
    name: of("name"),
    company: of("company"),
    email: of("emailaddr"),
    "address-line-1": of("address1"),
    "address-line-2": of("address2"),
    city: of("city"),
    state: of("state"),
    country: of("country"),
    zipcode: of("zip"),
    "phone-cc": of("telnocc"),
    phone: of("telno"),
  };
};

/** A contact in the form of wsctl. */
export const personOf = (person: typeof Person.Type) => {
  const fields = fieldsIn(person);
  const province = Array.findFirst(
    fields.country === "ES" ? Record.toEntries(provinces) : [],
    ([, called]) => called === fields.state,
  );
  return Registrar.recordedOf({
    ...Domain.namesOf(fields.name, fields.country),
    organization: fields.company === noCompany ? "" : fields.company,
    email: fields.email,
    phone: `+${fields["phone-cc"]}${fields.phone}`,
    street: fields["address-line-1"],
    streetMore: fields["address-line-2"],
    city: fields.city,
    state: Option.match(province, { onNone: () => fields.state, onSome: Tuple.get(0) }),
    postcode: fields.zipcode,
    country: fields.country,
  });
};

/** What a registry is told of a contact beside the rest, by the names of the parameters. */
type Told = Readonly<Record<string, string>>;

/** A contact that the customer keeps, and that any number of domains may have. */
export interface Contact {
  readonly id: number;
  readonly kind: string;
  readonly fields: Fields;
  /** What was asked. Nobody says what a contact was told of it that was there before. */
  readonly told: Told | null;
}

/** Somebody who shall be a contact of a domain. */
export interface Wanted {
  readonly kind: string;
  readonly fields: Fields;
  /** What follows from the rest, so that an equal contact was told the same. */
  readonly implied: Told;
  readonly told: Told;
}

/** Whether a contact is somebody, whatever capitals it is written with, and was told what has to be told. */
export const isOne = (contact: Contact, { fields, kind, told }: Wanted): boolean => {
  const plain = Record.map((text: string) => String.toLowerCase(String.trim(text)));
  return (
    contact.kind === kind &&
    Equal.equals(plain(contact.fields), plain(fields)) &&
    (Record.isEmptyRecord(told) || Equal.equals(contact.told, told))
  );
};

/** What goes to LogicBoxes of a new contact. */
export const addedOf = ({ fields, implied, kind, told }: Wanted) => ({
  type: kind,
  ...Struct.omit(fields, ["company", "address-line-2"]),
  // The registry of .es does not want to hear that an individual has none.
  company: kind === "EsContact" && fields.company === noCompany ? undefined : fields.company,
  "address-line-2": fields["address-line-2"] || undefined,
  attributes: { ...implied, ...told },
});

/** What the operator asks for the contact of the registrant rather than for the order is called so. */
const ofContact = "contact.";
const isOfContact = (_: string, parameter: string): boolean => String.startsWith(ofContact)(parameter);

/** What only the operator asks, as far as it goes with an order. */
export const withOrder = (parameters: Told): Told =>
  Record.filter(parameters, (value, parameter) => !isOfContact(value, parameter));
const withContact = (parameters: Told): Told =>
  Record.mapKeys(Record.filter(parameters, isOfContact), String.slice(ofContact.length));

/** Without what a registry is asked to take once and for all, which it was told with the registration. */
const changeable = (attributes: Registrar.Attributes.Attributes): Registrar.Attributes.Attributes =>
  Record.map(attributes, (some) => Array.filter(some, ({ field }) => field.isChangeable));

/** Who a registry shall know in a role, as it wants to be told of them. */
export const wantedFor = (
  {
    contacts,
    fields: values,
    name,
    parameters,
  }: Pick<Registrar.Transfer, "contacts" | "fields" | "name" | "parameters">,
  role: Registrar.Role,
  isRegistered: boolean,
): Wanted => {
  const kind = kindOf(name, role);
  const isRegistrant = role === "registrant";
  const attributes = isRegistrant ? ofRegistrant : ofAdmin;
  const wanted = {
    kind,
    fields: fieldsOf(contacts[role]),
    implied: {},
    told: {
      ...(isRegistrant ? withContact(parameters) : {}),
      ...toldOf(isRegistered ? changeable(attributes) : attributes, name, values),
    },
  };
  const { fields } = wanted;
  if (kind === "NlContact") {
    return { ...wanted, implied: { legalForm: fields.company === noCompany ? "PERSOON" : "ANDERS" } };
  }
  if (kind === "CaContact") {
    // The registry of .ca reads the name of an organization where that of a person would be.
    const called = isRegistrant ? contacts.registrant.organization || fields.name : fields.name;
    return { ...wanted, fields: { ...fields, name: called, company: noCompany } };
  }
  if (kind === "EsContact") {
    // Only individuals look after a domain of .es, and the number of one of them is asked.
    const person = contacts[isRegistrant ? "registrant" : "admin"];
    const their = fieldsOf(person);
    return {
      ...wanted,
      fields: {
        ...their,
        company: isRegistrant ? their.company : noCompany,
        state: (person.address.country === "ES" ? provinces[person.address.area] : undefined) ?? their.state,
      },
      implied: isRegistrant ? {} : { es_form_juridica: "1" },
    };
  }
  return wanted;
};
