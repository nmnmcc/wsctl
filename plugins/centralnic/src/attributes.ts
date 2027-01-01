/**
 * What CentralNic asks for the registries of some extensions, and the
 * parameters in which it is told. Only what its documentation describes is
 * here. The rest can be told as parameters.
 */
import { Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, Option, pipe, Predicate, Record, String } from "effect";

const { answer, coded, consent, text } = Registrar.Attributes;
const { Fields } = Registrar;

/** Asked before a registration only, as nobody can change it afterwards. */
const once = (attributes: ReadonlyArray<Registrar.Attributes.Attribute>) =>
  Array.map(attributes, ({ field, told }): Registrar.Attributes.Attribute => ({
    field: { ...field, isChangeable: false },
    told,
  }));

/** A choice whose codes are written in small letters here. */
const small = (field: Registrar.RegistryField, parameter: string): Registrar.Attributes.Attribute => ({
  field,
  told: (value) => (Predicate.isString(value) ? { [parameter]: String.toLowerCase(value) } : {}),
});

/** Only decides what else is asked, which says it as well. */
const silent = (field: Registrar.RegistryField): Registrar.Attributes.Attribute => ({ field, told: () => ({}) });

/** Something that is told of each of some contacts. */
const ofEach = (
  contacts: ReadonlyArray<string>,
  attribute: (contact: string) => Registrar.Attributes.Attribute,
  field: Registrar.RegistryField,
): Registrar.Attributes.Attribute => ({
  field,
  told: (value) =>
    Array.reduce(contacts, {}, (all: Readonly<Record<string, string>>, contact) => ({
      ...all,
      ...attribute(contact).told(value),
    })),
});

/** Who looks after a domain in Spain does all of it. */
const others = ["ADMIN", "TECH", "BILLING"];

/** The registry of Brazil wants its numbers with the signs between them. */
const punctuated = (id: string): string => {
  const digits = String.replaceAll(/\D/g, "")(id);
  return digits.length === 11
    ? String.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4")(digits)
    : String.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")(digits);
};

const british = once([
  text(Fields.ukLegalType, "X-UK-OWNER-CORPORATE-TYPE"),
  text(Fields.ukCompanyNumber, "X-UK-OWNER-CORPORATE-NUMBER"),
]);

const citizenship = small(Fields.euCitizenship, "X-EU-REGISTRANT-CITIZENSHIP");

const languages: Readonly<Record<string, string>> = { DS: "da", LI: "lt" };

export const attributes: Registrar.Attributes.Attributes = {
  ".us": once([
    text(Fields.usNexus, "X-US-NEXUS-CATEGORY"),
    text(Fields.usNexusCountry, "X-US-NEXUS-VALIDATOR"),
    text(Fields.usPurpose, "X-US-NEXUS-APPPURPOSE"),
  ]),
  ".ca": [text(Fields.caLegalType, "X-CA-LEGAL-TYPE")],
  ".eu": [
    {
      field: Fields.euLanguage,
      told: (value) =>
        Predicate.isString(value) ? { "X-EU-REGISTRANT-LANG": languages[value] ?? String.toLowerCase(value) } : {},
    },
    citizenship,
  ],
  ".uk": british,
  ".co.uk": british,
  ".me.uk": british,
  ".org.uk": british,
  ".es": [
    coded(Fields.esLegalForm, "X-ES-OWNER-LEGALFORM", {
      Individual: "1",
      EconomicInterestGroup: "39",
      Association: "47",
      SportsAssociation: "59",
      ProfessionalAssociation: "68",
      SavingsBank: "124",
      CommunityProperty: "150",
      CommunityofOwners: "152",
      OrderorReligiousInstitution: "164",
      Consulate: "181",
      PublicLawAssociation: "197",
      Embassy: "203",
      LocalAuthority: "229",
      SportsFederation: "269",
      Foundation: "286",
      MutualInsuranceCompany: "365",
      RegionalGovernmentBody: "434",
      CentralGovernmentBody: "436",
      PoliticalParty: "439",
      TradeUnion: "476",
      FarmPartnership: "510",
      PublicLimitedCompany: "524",
      CivilSociety: "554",
      GeneralPartnership: "560",
      GeneralandLimitedPartnership: "562",
      Cooperative: "566",
      WorkerownedCompany: "608",
      LimitedCompany: "612",
      SpanishOffice: "713",
      TemporaryAllianceofEnterprises: "717",
      WorkerownedLimitedCompany: "744",
      RegionalPublicEntity: "745",
      NationalPublicEntity: "746",
      LocalPublicEntity: "747",
      Others: "877",
      DesignationofOriginSupervisoryCouncil: "878",
      EntityManagingNaturalAreas: "879",
    }),
    coded(Fields.esIdType, "X-ES-OWNER-TIPO-IDENTIFICACION", { VATID: "1", ALIENID: "3", GENERICID: "0" }),
    text(Fields.esId, "X-ES-OWNER-IDENTIFICACION"),
    ofEach(
      others,
      (contact) =>
        coded(Fields.esAdminIdType, `X-ES-${contact}-TIPO-IDENTIFICACION`, {
          NATIONALIDENTITY: "1",
          ALIENID: "3",
          GENERICID: "0",
        }),
      Fields.esAdminIdType,
    ),
    ofEach(others, (contact) => text(Fields.esAdminId, `X-ES-${contact}-IDENTIFICACION`), Fields.esAdminId),
  ],
  ".fr": [
    silent(Fields.frLegalType),
    text(Fields.frBirthDate, "X-FR-BIRTHDATE"),
    // It calls the country the place, and the place the city.
    text(Fields.frBirthCountry, "X-FR-BIRTHPLACE"),
    text(Fields.frBirthPlace, "X-FR-BIRTHCITY"),
    text(Fields.frBirthPostcode, "X-FR-BIRTHPC"),
    text(Fields.frLegalId, "X-FR-SIREN-OR-SIRET"),
    text(Fields.frTrademark, "X-FR-TRADEMARK"),
    text(Fields.frDuns, "X-FR-DUNS"),
    text(Fields.frLocalId, "X-FR-LOCAL"),
    text(Fields.frJoDeclared, "X-FR-DATE-ASSOCIATION"),
    text(Fields.frJoPublished, "X-FR-DATE-PUBLICATION-JO"),
    text(Fields.frJoNumber, "X-FR-ANNOUNCE"),
    text(Fields.frJoPage, "X-FR-NUMERO-DE-PAGE-ANNOUNCE-JO"),
  ],
  ".it": [
    text(Fields.itEntityType, "X-IT-ENTITY-TYPE"),
    text(Fields.itNationality, "X-IT-NATIONALITY"),
    text(Fields.itTaxCode, "X-IT-PIN"),
    answer(Fields.itPublication, "X-IT-CONSENTFORPUBLISHING", "1", "0"),
    consent(Fields.itAgreement, {
      "X-IT-SECT3-LIABILITY": "1",
      "X-IT-SECT5-PERSONAL-DATA-FOR-REGISTRATION": "1",
      "X-IT-SECT6-PERSONAL-DATA-FOR-DIFFUSION": "1",
      "X-IT-SECT7-EXPLICIT-ACCEPTANCE": "1",
    }),
  ],
  ".com.br": once([
    {
      field: Fields.brId,
      told: (value) => (Predicate.isString(value) ? { "X-BR-REGISTER-NUMBER": punctuated(value) } : {}),
    },
  ]),
};

/** What is told when a domain comes from another registrar. Of everything else the registry knows already. */
const atTransfer: Registrar.Attributes.Attributes = { ".eu": [citizenship] };

/** France and what belongs to it. Only those who were born there tell the registry where. */
const french = ["FR", "RE", "MQ", "GP", "GF", "TF", "NC", "PF", "WF", "PM", "YT"];

/** The name of a parameter. CentralNic takes them in any case, but one that is there twice would be told twice. */
const named = (parameter: string): string =>
  pipe(String.toUpperCase(parameter), String.replaceAll(/[\s\p{Cc}=]/gu, ""));

const inOneCase = ({ fields, parameters }: Registrar.Answers): Registrar.Answers => ({
  fields,
  parameters: Record.mapKeys(parameters, named),
});

/** What is told of a domain beside its contacts. */
export const answersFor = (name: Registrar.HostName, answers: Registrar.Answers) => {
  const all: Readonly<Record<string, string>> = Registrar.Attributes.answersOf(attributes, name, inOneCase(answers));
  const isBornElsewhere = Option.exists(
    Record.get(all, "X-FR-BIRTHPLACE"),
    (country) => !Array.contains(french, String.toUpperCase(country)),
  );
  return isBornElsewhere ? Record.filter(all, (_, key) => key !== "X-FR-BIRTHCITY" && key !== "X-FR-BIRTHPC") : all;
};

/** The same of one that comes from another registrar. */
export const answersToTransfer = (name: Registrar.HostName, answers: Registrar.Answers) =>
  Registrar.Attributes.answersOf(atTransfer, name, inOneCase(answers));
