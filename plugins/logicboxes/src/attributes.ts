/**
 * What LogicBoxes asks for the registries of some extensions, and the
 * parameters in which it is told.
 */
import { Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, Record } from "effect";

const { coded, consent, text } = Registrar.Attributes;
const { Fields } = Registrar;

/** Asked before a registration only, as nobody can change it afterwards. */
const once = (attributes: ReadonlyArray<Registrar.Attributes.Attribute>) =>
  Array.map(attributes, ({ field, told }): Registrar.Attributes.Attribute => ({
    field: { ...field, isChangeable: false },
    told,
  }));

/** What it takes with the contact of the registrant. */
export const ofRegistrant: Registrar.Attributes.Attributes = {
  ".us": [text(Fields.usNexus, "category"), text(Fields.usPurpose, "purpose")],
  ".ca": [
    text(Fields.caLegalType, "CPR"),
    consent(Fields.caAgreement, { AgreementVersion: "2.0", AgreementValue: "y" }),
  ],
  ".com.br": once([text(Fields.brId, "organisationId")]),
  ".es": once([
    coded(Fields.esLegalForm, "es_form_juridica", {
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
    coded(Fields.esIdType, "es_tipo_identificacion", { VATID: "1", ALIENID: "3", GENERICID: "0" }),
    text(Fields.esId, "es_identificacion"),
  ]),
};

/** What it takes with the contact that looks after a domain, who is always an individual. */
export const ofAdmin: Registrar.Attributes.Attributes = {
  ".es": [
    coded(Fields.esAdminIdType, "es_tipo_identificacion", { NATIONALIDENTITY: "1", ALIENID: "3", GENERICID: "0" }),
    text(Fields.esAdminId, "es_identificacion"),
  ],
};

const businessNumbers = ["ACT BN", "NSW BN", "NT BN", "QLD BN", "SA BN", "TAS BN", "VIC BN", "WA BN"] as const;

const thirdLevelAustralian = once([
  text(Fields.auIdType(["ABN", "ACN", "ARBN", ...businessNumbers, "TM", "Other"]), "id-type"),
  text(Fields.auId, "id"),
  text(Fields.auEligibilityType, "eligibilityType"),
  text(Fields.auEligibilityName, "eligibilityName"),
  text(Fields.auRegistrantName(businessNumbers), "registrantName"),
  text(Fields.auPolicyReason, "policyReason"),
  consent(Fields.auWarranty, { isAUWarranty: "true" }),
]);

const withTerms = once([consent(Fields.registryTerms, { tnc: "y" })]);

/** What it takes with the registration, and never again. */
export const ofOrder: Registrar.Attributes.Attributes = {
  ".com.au": thirdLevelAustralian,
  ".net.au": thirdLevelAustralian,
  ".fr": once([consent(Fields.registryDisclosure, { tnc: "Y" })]),
  ...Record.fromIterableWith(
    [
      ".airforce",
      ".app",
      ".army",
      ".degree",
      ".dentist",
      ".dev",
      ".engineer",
      ".gives",
      ".law",
      ".market",
      ".mortgage",
      ".navy",
      ".page",
      ".rehab",
      ".software",
      ".vet",
      ".vote",
      ".voto",
    ],
    (extension) => [extension, withTerms],
  ),
};

/** Everything that is asked for an extension, whoever is told of it. */
export const asked = Registrar.Attributes.askedIn(
  Array.reduce([ofAdmin, ofOrder], ofRegistrant, (all, some) =>
    Record.union(all, some, (before, after) => [...before, ...after]),
  ),
);
