/**
 * What Enom asks for the registries of some extensions, which it calls extended
 * attributes, and the parameters in which it is told. Only what its
 * documentation describes is here. The rest can be told as parameters.
 */
import { Registrar } from "@nmnmcc/wsctl/plugin";
import { Predicate, String } from "effect";

const { consent, text } = Registrar.Attributes;
const { Fields } = Registrar;

/** A choice whose codes Enom writes in small letters. */
const small = (field: Registrar.RegistryField, parameter: string): Registrar.Attributes.Attribute => ({
  field,
  told: (value) => (Predicate.isString(value) ? { [parameter]: String.toLowerCase(value) } : {}),
});

const british = [
  text(Fields.ukLegalType, "uk_legal_type"),
  text(Fields.ukCompanyNumber, "uk_reg_co_no"),
  // It cannot be changed once the domain is registered.
  text({ ...Fields.ukRegisteredFor, isChangeable: false }, "registered_for"),
];

export const attributes: Registrar.Attributes.Attributes = {
  ".us": [
    text(Fields.usNexus, "us_nexus"),
    text(Fields.usNexusCountry, "global_cc_us"),
    text(Fields.usPurpose, "us_purpose"),
  ],
  ".ca": [
    small(Fields.caLegalType, "cira_legal_type"),
    text(Fields.caLanguage, "cira_language"),
    consent(Fields.caAgreement, { cira_agreement_version: "2.3", cira_agreement_value: "Y" }),
  ],
  ".uk": british,
  ".co.uk": british,
  ".me.uk": british,
  ".org.uk": british,
};
