/**
 * What NameSilo asks for the registries of some extensions, and the
 * parameters in which it is told.
 */
import { Registrar } from "@nmnmcc/wsctl/plugin";

const { coded, consent, text } = Registrar.Attributes;
const { Fields } = Registrar;

export const attributes: Registrar.Attributes.Attributes = {
  ".us": [text(Fields.usNexus, "usnc"), text(Fields.usPurpose, "usap")],
  ".ca": [
    text(Fields.caLegalType, "calf"),
    coded(Fields.caWhoisDisplay, "cawd", { Full: "1", Private: "0" }),
    text(Fields.caLanguage, "caln"),
    consent(Fields.caAgreement, { caag: "2.0" }),
  ],
  ".eu": [text(Fields.euCitizenship, "eucs")],
};
