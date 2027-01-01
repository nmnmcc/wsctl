/**
 * What wsctl's own registrars ask for the registries of some extensions, by
 * the keys of their fields. Only the server reads them, as forms get the texts
 * of each field with it.
 */
export const registryFields = {
  us_nexus: {
    name: "Connection to the United States",
    description: "Required by the registry of the United States",
    choices: {
      C11: "Citizen of the United States",
      C12: "Permanent resident of the United States",
      C21: "Organisation formed in the United States",
      C31: "Foreign organisation that regularly does business in the United States",
      C32: "Foreign organisation with an office or other facility in the United States",
    },
  },
  us_nexus_country: {
    name: "Country of the organisation",
    description: "Where a foreign organisation comes from",
  },
  us_purpose: {
    name: "Intended use",
    description: "What the domain is for",
    choices: {
      P1: "Business for profit",
      P2: "Non-profit organisation, club, association or religious organisation",
      P3: "Personal use",
      P4: "Education",
      P5: "Government",
    },
  },
  eu_whois_policy: {
    name: "Agrees to data disclosure under the registry’s policy",
    description:
      "The registry of .eu may disclose the data of the registrant when a public authority orders it, when a dispute resolution provider requests it, and as set out in its WHOIS policy",
  },
  eu_delete_policy: {
    name: "Agrees to the terms of renewal and deletion",
    description:
      "Without auto-renewal: renewal before the expiry and before the 20th of its month, or deletion by the registrar",
  },
  eu_language: {
    name: "Language of disputes",
    description: "The language in which a dispute about the domain is held",
  },
  eu_citizenship: {
    name: "Country of citizenship",
    description: "Of an individual who lives outside the European Union, Iceland, Liechtenstein and Norway",
  },
  ca_legal_type: {
    name: "Legal type of the registrant",
    description: "Who the registrant is for CIRA, the registry of .ca",
    choices: {
      CCO: "Corporation",
      CCT: "Canadian citizen",
      RES: "Permanent resident of Canada",
      GOV: "Government or government entity",
      EDU: "Educational institution",
      ASS: "Unincorporated association",
      HOP: "Hospital",
      PRT: "Partnership",
      TDM: "Owner of a trademark",
      TRD: "Trade union",
      PLT: "Political party",
      LAM: "Library, archive or museum",
      TRS: "Trust",
      ABO: "Aboriginal peoples",
      INB: "Indian band",
      LGR: "Legal representative",
      OMK: "Owner of an official mark",
      MAJ: "The Crown",
    },
  },
  ca_whois_display: {
    name: "Registrant in the WHOIS",
    description: "Details private for individuals only; all others in full",
    choices: { Full: "Shown in full", Private: "Kept private" },
  },
  ca_agreement: {
    name: "Agrees to the CIRA Registrant Agreement",
    description: "Version 2.0; required for every name by CIRA",
  },
  ca_language: {
    name: "Language of the registrant",
    description: "For messages from CIRA; English if none is selected",
  },
  uk_legal_type: {
    name: "Legal type of the registrant",
    description: "Who the registrant is for Nominet, the registry of .uk",
    choices: {
      IND: "Individual in the United Kingdom",
      FIND: "Individual outside the United Kingdom",
      LTD: "Limited company in the United Kingdom",
      PLC: "Public limited company in the United Kingdom",
      PTNR: "Partnership in the United Kingdom",
      LLP: "Limited liability partnership in the United Kingdom",
      IP: "Industrial and provident society in the United Kingdom",
      STRA: "Sole trader in the United Kingdom",
      SCH: "School in the United Kingdom",
      RCHAR: "Registered charity in the United Kingdom",
      GOV: "Government body in the United Kingdom",
      OTHER: "Other organisation in the United Kingdom",
      CRC: "Corporation by Royal Charter",
      FCORP: "Foreign company",
      STAT: "Statutory body in the United Kingdom",
      FOTHER: "Other foreign organisation",
    },
  },
  uk_company_number: {
    name: "Company number",
    description: "The number under which a company, a limited liability partnership or a charity is registered",
  },
  uk_registered_for: {
    name: "Registered for",
    description: "The company or the person that the domain is for",
  },
  au_id_type: {
    name: "Type of eligibility ID",
    description: "The number that shows that the registrant may have the name",
    choices: {
      ABN: "Australian Business Number (ABN)",
      ACN: "Australian Company Number (ACN)",
      ARBN: "Australian Registered Body Number (ARBN)",
      RBN: "Business registration number",
      "ACT BN": "Business number in the Australian Capital Territory",
      "NSW BN": "Business number in New South Wales",
      "NT BN": "Business number in the Northern Territory",
      "QLD BN": "Business number in Queensland",
      "SA BN": "Business number in South Australia",
      "TAS BN": "Business number in Tasmania",
      "VIC BN": "Business number in Victoria",
      "WA BN": "Business number in Western Australia",
      TM: "Trademark number",
      Other: "Other",
    },
  },
  au_id: {
    name: "Eligibility ID",
    description: "The number of the type selected above",
  },
  au_policy_reason: {
    name: "How the name belongs to the registrant",
    description: "",
    choices: {
      "1": "Name of the registrant or of its business, an abbreviation or an acronym of it",
      "2": "Closely and substantially connected to what the registrant does",
    },
  },
  au_warranty: {
    name: "Confirms that the registrant may have the name",
    description:
      "The registrant warrants that they meet the rules of auDA, the registry of .au, for this name, and that the information given is true and complete",
  },
  au_eligibility_type: {
    name: "Type of eligibility",
    description: "For a trademark, or for another type of ID",
    choices: {
      "Trademark Owner": "Owner of the trademark",
      "Pending TM Owner": "Applicant for the trademark",
      Other: "Other",
    },
  },
  au_eligibility_name: {
    name: "Owner of the trademark",
    description: "The name of the company that owns the trademark",
  },
  au_registrant_name: {
    name: "Name of the proprietor",
    description: "The individual who owns the business or the trademark",
  },
  es_id_type: {
    name: "Type of ID of the registrant",
    description: "",
    choices: {
      VATID: "Tax identification number (NIF)",
      ALIENID: "Foreigner identity number (NIE)",
      GENERICID: "Other identity document",
    },
  },
  es_id: {
    name: "ID of the registrant",
    description: "The number of the document selected above",
  },
  es_legal_form: {
    name: "Legal form of the registrant",
    description: "",
    choices: {
      Individual: "Individual",
      Association: "Association",
      CentralGovernmentBody: "Body of the central government",
      CivilSociety: "Civil partnership",
      CommunityofOwners: "Community of owners",
      CommunityProperty: "Community of property",
      Consulate: "Consulate",
      Cooperative: "Cooperative",
      DesignationofOriginSupervisoryCouncil: "Regulatory council of a designation of origin",
      EconomicInterestGroup: "Economic interest grouping",
      Embassy: "Embassy",
      EntityManagingNaturalAreas: "Body that manages natural areas",
      FarmPartnership: "Farm partnership",
      Foundation: "Foundation",
      GeneralandLimitedPartnership: "Limited partnership",
      GeneralPartnership: "General partnership",
      LimitedCompany: "Limited company",
      LocalAuthority: "Local authority",
      LocalPublicEntity: "Local public body",
      MutualInsuranceCompany: "Mutual insurance company",
      NationalPublicEntity: "National public body",
      OrderorReligiousInstitution: "Religious order or institution",
      PoliticalParty: "Political party",
      ProfessionalAssociation: "Professional association",
      PublicLawAssociation: "Association under public law",
      PublicLimitedCompany: "Public limited company",
      RegionalGovernmentBody: "Body of a regional government",
      RegionalPublicEntity: "Regional public body",
      SavingsBank: "Savings bank",
      SpanishOffice: "Spanish office",
      SportsAssociation: "Sports association",
      SportsFederation: "Sports federation",
      TemporaryAllianceofEnterprises: "Temporary joint venture",
      TradeUnion: "Trade union",
      WorkerownedCompany: "Worker-owned company",
      WorkerownedLimitedCompany: "Worker-owned limited company",
      Others: "Other",
    },
  },
  es_admin_id_type: {
    name: "Type of ID of the administrative contact",
    description: "",
    choices: {
      NATIONALIDENTITY: "Spanish identity card (DNI)",
      ALIENID: "Foreigner identity number (NIE)",
      GENERICID: "Other identity document",
    },
  },
  es_admin_id: {
    name: "ID of the administrative contact",
    description: "The number of the document selected above",
  },
  es_agreement: {
    name: "Agrees to the terms of the registry of .es",
    description: "",
  },
  de_address: {
    name: "The administrative contact has an address in Germany",
    description: "The registry of .de asks for it",
  },
  de_delete_policy: {
    name: "Agrees to the terms of renewal",
    description: "",
  },
  fr_legal_type: {
    name: "Legal type of the registrant",
    description: "",
    choices: { Individual: "Individual", Company: "Company or organisation" },
  },
  fr_birth_date: { name: "Date of birth", description: "Of an individual" },
  fr_birth_place: { name: "Place of birth", description: "Of an individual" },
  fr_birth_country: {
    name: "Country of birth",
    description: "Of an individual",
  },
  fr_birth_postcode: {
    name: "Postcode of the place of birth",
    description: "Of an individual born in France",
  },
  fr_legal_id: {
    name: "SIREN or SIRET number",
    description: "Of a French company: 9 digits, or 14",
  },
  fr_trademark: {
    name: "Number of a European trademark",
    description: "Of a company that has one",
  },
  fr_duns: {
    name: "DUNS number",
    description: "Of a company with its head office in the European Union, as issued by Dun & Bradstreet",
  },
  fr_local_id: {
    name: "Local company number",
    description: "Of a company with a number of a country in the European Economic Area",
  },
  fr_jo_declared: {
    name: "Declared on",
    description: "For an association in the Journal officiel: the day of its declaration, as YYYY-MM-DD",
  },
  fr_jo_published: {
    name: "Published on",
    description: "For an association: the day on which the Journal officiel published it, as YYYY-MM-DD",
  },
  fr_jo_number: {
    name: "Number of the Journal officiel",
    description: "For an association",
  },
  fr_jo_page: {
    name: "Page in the Journal officiel",
    description: "For an association: the page of the announcement",
  },
  it_entity_type: {
    name: "Type of the registrant",
    description: "Who the registrant is for the registry of .it",
    choices: {
      "1": "Individual",
      "2": "Company or sole proprietorship in Italy",
      "3": "Freelancer or professional in Italy",
      "4": "Non-profit organisation in Italy",
      "5": "Public body in Italy",
      "6": "Other organisation in Italy",
      "7": "Organisation in another country",
    },
  },
  it_nationality: {
    name: "Nationality",
    description: "Of an individual; of an organisation, the country of its seat",
  },
  it_tax_code: {
    name: "Tax code",
    description: "Codice fiscale or VAT number; of an individual without one, the number of an identity document",
  },
  it_publication: {
    name: "Agrees to publication in the WHOIS",
    description: "Optional for individuals only",
  },
  it_agreement: {
    name: "Agrees to the terms of the registry of .it",
    description:
      "Responsibility for the name, processing of personal data for registration and publication, and explicit acceptance of these clauses",
  },
  br_id: {
    name: "CPF or CNPJ",
    description: "The tax number of an individual or of an organisation in Brazil",
  },
  registry_disclosure: {
    name: "Agrees that the registry gets the contact details",
    description: "The registry of the extension may publish them in the WHOIS",
  },
  registry_terms: {
    name: "Agrees to the terms of the registry",
    description: "For names below this extension",
  },
  nu_id: {
    name: "Swedish ID number",
    description:
      "The personal identity number of someone who lives in Sweden, or the organisation number of a company registered there",
  },
  nu_vat: {
    name: "VAT number",
    description: "Of a Swedish organisation, optional",
  },
};

export type RegistryFieldWords = typeof registryFields;
