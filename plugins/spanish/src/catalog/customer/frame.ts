import type { CustomerTexts } from "@nmnmcc/wsctl/plugin/catalog";

export const frame: CustomerTexts["frame"] = {
  history: "Historial",
  areas: {
    products: "Productos",
    billing: "Facturación",
    support: "Soporte",
    account: "Cuenta",
  },
  terms: "Condiciones del servicio",
  mailsIn: (language) => `Correos y documentos: ${language}`,
  switchAccount: "Cambiar de cuenta",
  privacy: "Política de privacidad",
  accept: <A>(terms: A, privacy: A | null): ReadonlyArray<A | string> =>
    privacy === null ? ["Aceptar las ", terms] : ["Aceptar las ", terms, " y la ", privacy],
  privacyChoices: "Opciones de privacidad",
  closedToOthers: "Cerrado para clientes, abierto para el personal",
  cannotOrder: (account) => `Sin permiso para hacer pedidos en la cuenta ${account}`,
  closeIssue: (issue: string): string => `Cerrar el aviso: ${issue}`,
  unverified: "Dirección de correo electrónico sin confirmar",
  sendAgain: "Volver a enviar el enlace",
  sent: "Enlace enviado",
  /** What stands above every page while staff see the account as its customer does. */
  errand: {
    title: "Acceso del personal",
    readOnly: "Solo lectura",
    mayChange: "Puede editar",
    left: (time: string) => `Quedan ${time}`,
    allow: "Permitir edición",
    end: "Finalizar",
  },
};
