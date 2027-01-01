/**
 * What the registries of some extensions ask at OpenSRS, and where it is told:
 * with the domain, or with one of its contacts.
 */
import { type Domain, Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, Record, String } from "effect";

import type { Things } from "./protocol.ts";

const { coded, text } = Registrar.Attributes;
const { Fields } = Registrar;

/** The registry wants the number of more kinds of organizations than others say. */
const ukNumber: Registrar.RegistryField = {
  ...Fields.ukCompanyNumber,
  required: { when: Fields.ukLegalType.key, is: ["LTD", "PLC", "LLP", "IP", "SCH", "RCHAR"] },
};
const uk = [
  text(Fields.ukLegalType, "registrant_type"),
  text(ukNumber, "registration_number"),
  text(Fields.ukRegisteredFor, "trading_name"),
];
const es = [
  coded(Fields.esIdType, "es_id_type", { VATID: "nif", ALIENID: "nie", GENERICID: "other" }),
  text(Fields.esId, "es_id_number"),
];
const it = [
  text(Fields.itEntityType, "entity_type"),
  text(Fields.itNationality, "nationality_code"),
  text(Fields.itTaxCode, "reg_code"),
];

/** What is told of a domain. */
export const ofDomain: Registrar.Attributes.Attributes = {
  ".us": [
    text(Fields.usNexus, "category"),
    text(Fields.usNexusCountry, "validator"),
    text(Fields.usPurpose, "app_purpose"),
  ],
  ".ca": [text(Fields.caLegalType, "legal_type")],
  ".uk": uk,
  ".co.uk": uk,
  ".org.uk": uk,
  ".me.uk": uk,
  ".es": es,
  ".fr": [
    coded(Fields.frLegalType, "registrant_type", { Individual: "individual", Company: "organization" }),
    text(Fields.frLegalId, "siren_siret"),
    text(Fields.frTrademark, "trademark_number"),
  ],
  ".it": it,
};

/** What is told of the registrant. */
export const ofRegistrant: Registrar.Attributes.Attributes = {
  ".ca": [coded(Fields.caLanguage, "lang", { en: "EN", fr: "FR" })],
  ".eu": [
    // OpenSRS has no Bulgarian and no Romanian.
    coded(Fields.euLanguage, "lang", {
      CS: "cs",
      DS: "da",
      DE: "de",
      EL: "el",
      EN: "en",
      ES: "es",
      ET: "et",
      FI: "fi",
      FR: "fr",
      HU: "hu",
      IT: "it",
      LI: "lt",
      LV: "lv",
      MT: "mt",
      NL: "nl",
      PL: "pl",
      PT: "pt",
      SK: "sk",
      SL: "sl",
      SV: "sv",
    }),
    text(Fields.euCitizenship, "country_of_citizenship"),
  ],
  ".es": es,
  ".it": it,
};

/** What is told of everybody else. The registry of .es asks who each of them is, and wsctl asks it of one. */
export const ofOthers: Registrar.Attributes.Attributes = {
  ".es": [
    coded(Fields.esAdminIdType, "es_id_type", { NATIONALIDENTITY: "nif", ALIENID: "nie", GENERICID: "other" }),
    text(Fields.esAdminId, "es_id_number"),
  ],
};

/** What is asked for each extension, each thing once. */
export const asked: Registrar.Asked = Array.reduce(
  [ofDomain, ofRegistrant, ofOthers],
  Record.empty<string, ReadonlyArray<Registrar.RegistryField>>(),
  (fields, attributes) =>
    Record.union(fields, Registrar.Attributes.askedIn(attributes), (some, others) =>
      Array.dedupeWith([...some, ...others], (one, other) => one.key === other.key),
    ),
);

/** The last part of an extension, which says whose registry it is. */
export const endOf = (name: Domain.HostName): string => Array.lastNonEmpty(String.split(".")(name));

/** The names under which OpenSRS takes what registries ask. All others take it as further information on the registrant. */
const places: Readonly<Record<string, string>> = {
  asia: "ced_info",
  au: "au_registrant_info",
  it: "it_registrant_info",
  pro: "professional_data",
  us: "nexus",
  xxx: "ipr_data",
};
export const placeOf = (name: Domain.HostName): string => places[endOf(name)] ?? "registrant_extra_info";

/** What a registry is told of a domain, in the place where OpenSRS takes it. Nothing if there is nothing to tell. */
export const dataOf = (name: Domain.HostName, told: Readonly<Record<string, string>>): Things | undefined => {
  if (Record.isEmptyRecord(told)) return undefined;
  return endOf(name) === "br" ? told : { [placeOf(name)]: told };
};

/** What both the operator and the registry want to be told of a domain. */
export const toldOf = (name: Domain.HostName, answers: Registrar.Answers): Readonly<Record<string, string>> =>
  Registrar.Attributes.answersOf(ofDomain, name, answers);

/** Extensions whose domains take other answers later. The rest is told with another registrant, or never again. */
export const takesAnswers = (name: Domain.HostName): boolean =>
  Array.contains(["asia", "coop", "it", "jobs", "lv", "mx", "pro", "ro", "ru", "uk", "us", "za"], endOf(name));

/** Extensions whose domains get another registrant by a trade. */
export const isTraded = (name: Domain.HostName): boolean =>
  String.endsWith(".com.ar")(name) ||
  Array.contains(String.split(" ")("au cl dk fi fr hk hu il my no nu pm re ro ru se sg tf wf yt"), endOf(name));
