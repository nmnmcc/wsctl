/**
 * What Openprovider asks for the registries of some extensions, and where it
 * is told. Some of it belongs to the domain and some to a contact: that is
 * called by its path in the contact, after `customer.` for the registrant and
 * after `admin.` for everybody else. The operator can call it so as well.
 */
import { Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, Record, String } from "effect";

const { consent, text } = Registrar.Attributes;
const { Fields } = Registrar;

/** The forms that Nominet knows for registrants of the United Kingdom. Others have none to choose. */
const british = [
  "IND",
  "STRA",
  "PTNR",
  "LTD",
  "PLC",
  "LLP",
  "IP",
  "RCHAR",
  "SCH",
  "GOV",
  "CRC",
  "STAT",
  "OTHER",
] as const;

const ofNominet = (field: Registrar.RegistryField): Registrar.RegistryField => {
  const { shape } = field;
  if (shape._tag !== "Choice") return field;
  const choices = Array.filter(shape.choices, ({ value }) => Array.contains<string>(british, value));
  return Array.isReadonlyArrayNonEmpty(choices) ? { ...field, required: "never", shape: { ...shape, choices } } : field;
};

const inBritain = [text(ofNominet(Fields.ukLegalType), "customer.extension_additional_data.legal_type")];

/** A number that is the only one asked for, and so not the one of a document that was chosen before. */
const alone = (field: Registrar.RegistryField): Registrar.RegistryField => ({
  ...field,
  description: {},
});

const digitsOf = String.replaceAll(/\D/g, "");

/** The tax number of Brazil, with the signs that Openprovider wants in it. It tells an individual from a company. */
const brazilian: Registrar.Attributes.Attribute = {
  field: { ...Fields.brId, isChangeable: false },
  told: (value) => {
    const digits = digitsOf(`${value}`);
    return digits.length === 11
      ? {
          "customer.additional_data.social_security_number": String.replace(
            /^(\d{3})(\d{3})(\d{3})(\d{2})$/,
            "$1.$2.$3-$4",
          )(digits),
        }
      : { "customer.vat": String.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")(digits) };
  },
};

/** The number of whoever it belongs to goes by another name for companies, which `contacts.ts` knows. */
export const number = "extension_additional_data.number";

export const attributes: Registrar.Attributes.Attributes = {
  ".us": [
    text(Fields.usNexus, "customer.extension_additional_data.nexus_category"),
    text(Fields.usPurpose, "customer.extension_additional_data.applicant_purpose"),
  ],
  ".ca": [text(Fields.caLegalType, "legal_type")],
  ".eu": [text(Fields.euCitizenship, "customer.extension_additional_data.country_of_citizenship")],
  ".uk": inBritain,
  ".co.uk": inBritain,
  ".org.uk": inBritain,
  ".me.uk": inBritain,
  ".es": [
    text(alone(Fields.esId), `customer.${number}`),
    text(alone(Fields.esAdminId), `admin.${number}`),
    // It is taken with the registration only.
    consent({ ...Fields.esAgreement, required: "always", isChangeable: false }, { es_annex_acceptance: "1" }),
  ],
  ".com.br": [brazilian],
};

/** Without what a registry is asked to take once and for all. */
export const changeable: Registrar.Attributes.Attributes = Record.map(attributes, (some) =>
  Array.filter(some, ({ field }) => field.isChangeable),
);
