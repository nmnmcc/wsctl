import type { RegistryFieldWords } from "@nmnmcc/wsctl/plugin/catalog";

export const registryFields: RegistryFieldWords = {
  us_nexus: {
    name: "Vínculo con Estados Unidos",
    description: "Lo exige el registro de Estados Unidos",
    choices: {
      C11: "Persona con ciudadanía de Estados Unidos",
      C12: "Persona con residencia permanente en Estados Unidos",
      C21: "Organización constituida en Estados Unidos",
      C31: "Organización extranjera con actividad comercial habitual en Estados Unidos",
      C32: "Organización extranjera con una oficina u otra instalación en Estados Unidos",
    },
  },
  us_nexus_country: {
    name: "País de la organización",
    description: "De dónde procede una organización extranjera",
  },
  us_purpose: {
    name: "Uso previsto",
    description: "Para qué sirve el dominio",
    choices: {
      P1: "Actividad con fines de lucro",
      P2: "Organización sin fines de lucro, club, asociación u organización religiosa",
      P3: "Uso personal",
      P4: "Educación",
      P5: "Administración pública",
    },
  },
  eu_whois_policy: {
    name: "Acepta la divulgación de datos según la política del registro",
    description:
      "El registro de .eu puede divulgar los datos del titular cuando lo ordene una autoridad pública, cuando lo solicite un proveedor de resolución de litigios y en los casos previstos en su política de WHOIS",
  },
  eu_delete_policy: {
    name: "Acepta las condiciones de renovación y eliminación",
    description:
      "Sin renovación automática: renovación antes de la fecha de caducidad y antes del día 20 de ese mes, o eliminación por el registrador",
  },
  eu_language: {
    name: "Idioma de los litigios",
    description: "El idioma en que se tramita un litigio sobre el dominio",
  },
  eu_citizenship: {
    name: "País de ciudadanía",
    description: "De una persona física que vive fuera de la Unión Europea, Islandia, Liechtenstein y Noruega",
  },
  ca_legal_type: {
    name: "Tipo jurídico del titular",
    description: "Cómo clasifica al titular CIRA, el registro de .ca",
    choices: {
      CCO: "Sociedad mercantil",
      CCT: "Persona con ciudadanía canadiense",
      RES: "Persona con residencia permanente en Canadá",
      GOV: "Gobierno o entidad gubernamental",
      EDU: "Institución educativa",
      ASS: "Asociación sin personalidad jurídica",
      HOP: "Hospital",
      PRT: "Sociedad de personas",
      TDM: "Titular de una marca",
      TRD: "Sindicato",
      PLT: "Partido político",
      LAM: "Biblioteca, archivo o museo",
      TRS: "Fideicomiso (trust)",
      ABO: "Pueblos indígenas",
      INB: "Comunidad indígena (Indian band)",
      LGR: "Representante legal",
      OMK: "Titular de una marca oficial",
      MAJ: "La Corona",
    },
  },
  ca_whois_display: {
    name: "Titular en el WHOIS",
    description: "Datos privados solo para personas físicas; completos para los demás",
    choices: { Full: "Se muestran completos", Private: "Se mantienen privados" },
  },
  ca_agreement: {
    name: "Acepta el contrato de titular de CIRA",
    description: "Versión 2.0; CIRA lo exige para todos los nombres",
  },
  ca_language: {
    name: "Idioma del titular",
    description: "Para los mensajes de CIRA; inglés si no se selecciona ninguno",
  },
  uk_legal_type: {
    name: "Tipo jurídico del titular",
    description: "Cómo clasifica al titular Nominet, el registro de .uk",
    choices: {
      IND: "Persona física en el Reino Unido",
      FIND: "Persona física fuera del Reino Unido",
      LTD: "Sociedad de responsabilidad limitada (Ltd) en el Reino Unido",
      PLC: "Sociedad anónima (PLC) en el Reino Unido",
      PTNR: "Sociedad de personas en el Reino Unido",
      LLP: "Sociedad de personas de responsabilidad limitada (LLP) en el Reino Unido",
      IP: "Sociedad cooperativa (Industrial and Provident Society) en el Reino Unido",
      STRA: "Empresa individual en el Reino Unido",
      SCH: "Centro escolar en el Reino Unido",
      RCHAR: "Organización benéfica registrada en el Reino Unido",
      GOV: "Organismo gubernamental en el Reino Unido",
      OTHER: "Otra organización en el Reino Unido",
      CRC: "Corporación constituida por carta real",
      FCORP: "Empresa extranjera",
      STAT: "Organismo creado por ley en el Reino Unido",
      FOTHER: "Otra organización extranjera",
    },
  },
  uk_company_number: {
    name: "Número de registro de la empresa",
    description: "El número con el que está registrada una empresa, una LLP o una organización benéfica",
  },
  uk_registered_for: {
    name: "Registrado para",
    description: "La empresa o la persona a la que se destina el dominio",
  },
  au_id_type: {
    name: "Tipo de identificador de elegibilidad",
    description: "El número que demuestra que el titular puede tener el nombre",
    choices: {
      ABN: "Número de empresa australiano (ABN)",
      ACN: "Número de sociedad australiano (ACN)",
      ARBN: "Número de entidad registrada australiano (ARBN)",
      RBN: "Número de registro de la empresa",
      "ACT BN": "Número de empresa en el Territorio de la Capital Australiana",
      "NSW BN": "Número de empresa en Nueva Gales del Sur",
      "NT BN": "Número de empresa en el Territorio del Norte",
      "QLD BN": "Número de empresa en Queensland",
      "SA BN": "Número de empresa en Australia Meridional",
      "TAS BN": "Número de empresa en Tasmania",
      "VIC BN": "Número de empresa en Victoria",
      "WA BN": "Número de empresa en Australia Occidental",
      TM: "Número de marca",
      Other: "Otro",
    },
  },
  au_id: {
    name: "Identificador de elegibilidad",
    description: "El número del tipo seleccionado arriba",
  },
  au_policy_reason: {
    name: "Relación del nombre con el titular",
    description: "",
    choices: {
      "1": "Nombre del titular o de su empresa, o una abreviatura o sigla de ese nombre",
      "2": "Relación estrecha y sustancial con la actividad del titular",
    },
  },
  au_warranty: {
    name: "Confirma que el titular puede tener el nombre",
    description:
      "El titular garantiza que cumple las normas de auDA, el registro de .au, para este nombre, y que la información facilitada es veraz y completa",
  },
  au_eligibility_type: {
    name: "Tipo de elegibilidad",
    description: "Para una marca o para otro tipo de identificador",
    choices: {
      "Trademark Owner": "Titular de la marca",
      "Pending TM Owner": "Solicitante de la marca",
      Other: "Otro",
    },
  },
  au_eligibility_name: {
    name: "Titular de la marca",
    description: "El nombre de la empresa titular de la marca",
  },
  au_registrant_name: {
    name: "Nombre de la persona propietaria",
    description: "La persona física a la que pertenece la empresa o la marca",
  },
  es_id_type: {
    name: "Tipo de identificación del titular",
    description: "",
    choices: {
      VATID: "Número de identificación fiscal (NIF)",
      ALIENID: "Número de identidad de extranjero (NIE)",
      GENERICID: "Otro documento de identidad",
    },
  },
  es_id: {
    name: "Identificación del titular",
    description: "El número del documento seleccionado arriba",
  },
  es_legal_form: {
    name: "Forma jurídica del titular",
    description: "",
    choices: {
      Individual: "Persona física",
      Association: "Asociación",
      CentralGovernmentBody: "Órgano de la Administración General del Estado",
      CivilSociety: "Sociedad civil",
      CommunityofOwners: "Comunidad de propietarios",
      CommunityProperty: "Comunidad de bienes",
      Consulate: "Consulado",
      Cooperative: "Sociedad cooperativa",
      DesignationofOriginSupervisoryCouncil: "Consejo regulador de denominación de origen",
      EconomicInterestGroup: "Agrupación de interés económico",
      Embassy: "Embajada",
      EntityManagingNaturalAreas: "Entidad gestora de espacios naturales",
      FarmPartnership: "Sociedad agraria de transformación",
      Foundation: "Fundación",
      GeneralandLimitedPartnership: "Sociedad comanditaria",
      GeneralPartnership: "Sociedad colectiva",
      LimitedCompany: "Sociedad limitada",
      LocalAuthority: "Administración local",
      LocalPublicEntity: "Entidad pública local",
      MutualInsuranceCompany: "Mutua de seguros",
      NationalPublicEntity: "Entidad pública estatal",
      OrderorReligiousInstitution: "Orden o institución religiosa",
      PoliticalParty: "Partido político",
      ProfessionalAssociation: "Asociación profesional",
      PublicLawAssociation: "Asociación de derecho público",
      PublicLimitedCompany: "Sociedad anónima",
      RegionalGovernmentBody: "Órgano de la Administración autonómica",
      RegionalPublicEntity: "Entidad pública autonómica",
      SavingsBank: "Caja de ahorros",
      SpanishOffice: "Oficina en España",
      SportsAssociation: "Asociación deportiva",
      SportsFederation: "Federación deportiva",
      TemporaryAllianceofEnterprises: "Unión temporal de empresas",
      TradeUnion: "Sindicato",
      WorkerownedCompany: "Sociedad anónima laboral",
      WorkerownedLimitedCompany: "Sociedad limitada laboral",
      Others: "Otras",
    },
  },
  es_admin_id_type: {
    name: "Tipo de identificación del contacto administrativo",
    description: "",
    choices: {
      NATIONALIDENTITY: "Documento nacional de identidad (DNI)",
      ALIENID: "Número de identidad de extranjero (NIE)",
      GENERICID: "Otro documento de identidad",
    },
  },
  es_admin_id: {
    name: "Identificación del contacto administrativo",
    description: "El número del documento seleccionado arriba",
  },
  es_agreement: {
    name: "Acepta las condiciones del registro de .es",
    description: "",
  },
  de_address: {
    name: "El contacto administrativo tiene una dirección en Alemania",
    description: "Lo pide el registro de .de",
  },
  de_delete_policy: {
    name: "Acepta las condiciones de renovación",
    description: "",
  },
  fr_legal_type: {
    name: "Tipo jurídico del titular",
    description: "",
    choices: { Individual: "Persona física", Company: "Empresa u organización" },
  },
  fr_birth_date: { name: "Fecha de nacimiento", description: "De una persona física" },
  fr_birth_place: { name: "Lugar de nacimiento", description: "De una persona física" },
  fr_birth_country: {
    name: "País de nacimiento",
    description: "De una persona física",
  },
  fr_birth_postcode: {
    name: "Código postal del lugar de nacimiento",
    description: "De una persona física nacida en Francia",
  },
  fr_legal_id: {
    name: "Número SIREN o SIRET",
    description: "De una empresa francesa: 9 o 14 dígitos",
  },
  fr_trademark: {
    name: "Número de una marca europea",
    description: "De una empresa que tenga una",
  },
  fr_duns: {
    name: "Número DUNS",
    description: "De una empresa con sede en la Unión Europea, asignado por Dun & Bradstreet",
  },
  fr_local_id: {
    name: "Número local de la empresa",
    description: "De una empresa con un número de un país del Espacio Económico Europeo",
  },
  fr_jo_declared: {
    name: "Declarada el",
    description: "Para una asociación en el Journal officiel: el día de su declaración, con el formato YYYY-MM-DD",
  },
  fr_jo_published: {
    name: "Publicada el",
    description: "Para una asociación: el día en que la publicó el Journal officiel, con el formato YYYY-MM-DD",
  },
  fr_jo_number: {
    name: "Número del Journal officiel",
    description: "Para una asociación",
  },
  fr_jo_page: {
    name: "Página en el Journal officiel",
    description: "Para una asociación: la página del anuncio",
  },
  it_entity_type: {
    name: "Tipo de titular",
    description: "Qué es el titular para el registro de .it",
    choices: {
      "1": "Persona física",
      "2": "Empresa o empresa individual en Italia",
      "3": "Profesional autónomo en Italia",
      "4": "Organización sin ánimo de lucro en Italia",
      "5": "Organismo público en Italia",
      "6": "Otra organización en Italia",
      "7": "Organización de otro país",
    },
  },
  it_nationality: {
    name: "Nacionalidad",
    description: "De una persona física; de una organización, el país de su sede",
  },
  it_tax_code: {
    name: "Código fiscal",
    description:
      "Codice fiscale o número de IVA; de una persona física sin ninguno, el número de un documento de identidad",
  },
  it_publication: {
    name: "Acepta la publicación en el WHOIS",
    description: "Opcional solo para personas físicas",
  },
  it_agreement: {
    name: "Acepta las condiciones del registro de .it",
    description:
      "Responsabilidad por el nombre, tratamiento de datos personales para el registro y la publicación, y aceptación expresa de estas cláusulas",
  },
  br_id: {
    name: "CPF o CNPJ",
    description: "El número fiscal de una persona física o de una organización en Brasil",
  },
  registry_disclosure: {
    name: "Acepta que el registro reciba los datos de contacto",
    description: "El registro de la extensión puede publicarlos en el WHOIS",
  },
  registry_terms: {
    name: "Acepta las condiciones del registro",
    description: "Para los nombres de esta extensión",
  },
  nu_id: {
    name: "Número de identificación sueco",
    description:
      "El número de identidad personal de quien vive en Suecia o el número de organización de una empresa registrada allí",
  },
  nu_vat: {
    name: "Número de IVA",
    description: "De una organización sueca, opcional",
  },
};
