import {
  type ContactPermission,
  type Count,
  type DailyTask,
  endonymOf,
  firstWay,
  type Format,
  type KeyReplaced,
  listed,
  type Messages,
  outlineOf,
  type ServerCheck,
  sidesOf,
  type SignInNotice,
  type SignInWay,
  type SignUp,
  type TicketChange,
} from "@nmnmcc/wsctl/plugin/catalog";

import { plural } from "./plural.ts";
import { vocabulary } from "./vocabulary.ts";

const years = (n: Count) => plural(n, { one: `${n.text} año`, many: `${n.text} de años`, other: `${n.text} años` });

export const device: Messages["device"] = ({ browser, system }) =>
  browser === null || system === null ? (browser ?? system ?? "Dispositivo desconocido") : `${browser} en ${system}`;

export const byProgram: Messages["byProgram"] = (name, key) => `${name}, clave de API «${key}»`;

export const invoice: Messages["invoice"] = {
  payment: (number, company, count) =>
    plural(count, {
      one: `Factura ${number} – ${company}`,
      many: `Facturas ${number} – ${company}`,
      other: `Facturas ${number} – ${company}`,
    }),
  keeping: (company) => `Método de pago para ${company}`,
  onward: "Continuar al proveedor de pagos",
  named: (name, domain) => `${name} – ${domain}`,
  during: (what, period) => `${what} (${period})`,
  worked: (what, hours, rate) => `${what} (${hours} h a ${rate})`,
  done: (day, what) => `${day}: ${what}`,
  projectTask: (project, task) => `${project}: ${task}`,
  option: (name, choice) => `${name}: ${choice}`,
  setupFee: (name) => `${name} – cuota de alta`,
  unused: (name) => `${name}, días no utilizados`,
  promotion: (code, name) => `Promoción ${code} – ${name}`,
  bundle: (bundle, name) => `${bundle} – ${name}`,
  adjustment: (reason, name) => `${reason} – ${name}`,
  registration: (domain, n) => `Registro de ${domain} por ${years(n)}`,
  transfer: (domain, n) => `Transferencia de ${domain} con ${years(n)} más`,
  renewal: (domain, n) => `Renovación de ${domain} por ${years(n)}`,
  includedWith: (name) => `Incluido con ${name}`,
  forYears: {
    register: (n) => `Registro, ${years(n)}`,
    transfer: (n) => `Transferencia, ${years(n)} más`,
  },
  change: (from, to) => `Cambio de ${from} a ${to}`,
  changedOptions: (name) => `Cambio de opciones de ${name}`,
  priceThen: (price) => `Precio a partir de entonces: ${price}`,
  serviceGoesOn: (name) => `Renovación de ${name}`,
  domainGoesOn: "Renovación",
  usage: (metric, what) => `${metric}: ${what}`,
  used: {
    average: (used, included) => `Promedio de los días: ${used}${included === null ? "" : `, incluido: ${included}`}`,
    sum: (used, included) => `Consumido: ${used}${included === null ? "" : `, incluido: ${included}`}`,
  },
  charged: (quantity, price, part, amount) =>
    `${quantity} × ${price}${part === null ? "" : ` × ${part} del mes`} = ${amount}`,
  quote: (number, subject) => `Presupuesto ${number}: ${subject}`,
  deposit: (share, what) => `Anticipo (${share}): ${what}`,
  rest: (share, what) => `Resto (${share}): ${what}`,
  lateFee: "Recargo por demora",
  late: {
    grace: (domain) => `Recargo por renovación tardía de ${domain}`,
    redemption: (domain) => `Recargo por recuperación de ${domain}`,
  },
  funds: "Saldo de la cuenta",
  refunded: "Pago reembolsado",
  withdrawn: "Factura anulada",
  replaced: "Sustituida por otra factura",
  taxIdConfirmed: "Número de IVA confirmado, inversión del sujeto pasivo",
  paidLate: "Pago vencido",
  neverPaid: "Sin pagar",
  waived: "Resto condonado",
  serviceEnds: "Servicio no renovado",
  handedOver: "Traspaso a otro cliente",
  paused: "Sin facturar durante una suspensión",
  notRenewed: "Dominio no renovado",
  extraEnds: "Complemento del dominio finalizado",
  changeWithdrawn: "Cambio retirado",
  orderWithdrawn: "Pedido cancelado",
  contractWithdrawn: "Desistimiento del contrato",
};

export const suspension: Messages["suspension"] = {
  Overdue: () => "Pago vencido",
  WithParent: () => "Servicio principal suspendido",
  Limit: () => "Límite de consumo de este mes alcanzado",
  Staff: ({ note }) => (note === "" ? "Decisión del personal" : note),
};

export const credit: Messages["credit"] = () => ({
  Applied: ({ invoice: number }) => `Usado para la factura ${number}`,
  Overpaid: ({ invoice: number }) => `Pago en exceso de la factura ${number}`,
  FundsAdded: ({ invoice: number }) => `Comprado con la factura ${number}`,
  Received: ({ payment }) => `Pago ${payment}`,
  PaidOut: ({ payment }) => `Pago de saldo: ${payment}`,
  InvoiceCancelled: ({ invoice: number }) => `Devuelto por la factura anulada ${number}`,
  InvoiceReduced: ({ invoice: number }) => `Devuelto por la factura reducida ${number}`,
  PaymentCredited: ({ payment }) => `Reembolso del pago ${payment}`,
  OrderWithdrawn: ({ order }) => `Pagado por el pedido cancelado ${order}`,
  RefundTaken: ({ refund }) => `Pagado con el reembolso ${refund}`,
  PaymentStruck: ({ payment }) => `Pago ${payment} anulado`,
  WrittenOff: ({ refund }) => `Dado de baja: el reembolso ${refund} incluía saldo ya gastado`,
  Commission: () => "Comisión de afiliado",
  PayoutRequested: () => "Por pagar a una cuenta bancaria",
  PayoutReturned: () => "Pago de saldo no realizado",
  Imported: () => "Importado del sistema anterior",
  Adjusted: ({ note }) => note,
});

type Said = Parameters<Messages["activity"]>[1];
/** What was there before is named if there was something. */
const wasAndIs = (said: Said, { from, to }: Pick<TicketChange, "from" | "to">): string =>
  from === null && to === null ? "" : ` (${from === null ? "" : `${said(from)} → `}${to === null ? "–" : said(to)})`;
/** All that is different of a record, after what was done to it. An entry from before the log had it says nothing of it. */
const different = <Change extends Pick<TicketChange, "from" | "to">>(
  said: Said,
  deed: string,
  nameOf: (change: Change) => string,
  changes: ReadonlyArray<Change> = [],
): string =>
  changes.length > 0
    ? `${deed}: ${changes.map((change) => `${nameOf(change)}${wasAndIs(said, change)}`).join("; ")}`
    : deed;

export const records: Messages["records"] = {
  admin: "cuenta de administración",
  affiliate: "cuenta de afiliado",
  announcement: "anuncio",
  apiKey: "clave de API",
  accountKey: "clave de API de la cuenta",
  article: "artículo",
  block: "regla de bloqueo",
  trustedNetwork: "red permitida",
  ipRange: "rango de IP",
  identity_provider: "servicio de inicio de sesión",
  botProtection: "protección contra bots",
  application: "aplicación",
  accessPoint: "punto de acceso Peppol",
  rateSource: "fuente de tipos de cambio",
  relay: "servicio de envío de correo",
  assessor: "servicio de control de fraude",
  captcha: "servicio de captcha",
  secondStep: "servicio de segundo paso",
  bookkeeper: "programa de contabilidad",
  mailingList: "servicio de boletines",
  exporter: "formato de archivos contables",
  certificateSupplier: "proveedor de certificados",
  connector: "conector",
  decider: "conjunto de reglas",
  taxService: "servicio de impuestos",
  invoiceSystem: "sistema nacional de facturación",
  authority: "autoridad fiscal",
  staffNote: "nota",
  calendarEvent: "evento",
  campaign: "campaña",
  conditionSet: "condiciones guardadas",
  cannedReply: "respuesta predefinida",
  category: "categoría",
  contact: "contacto",
  currency: "moneda",
  customer: "cliente",
  customerGroup: "grupo de clientes",
  ownPage: "página",
  department: "departamento",
  dispatch: "informe periódico",
  deliveryServer: "servidor SFTP para informes",
  domain: "dominio",
  followUp: "mensaje de seguimiento",
  extensionCategory: "categoría de extensiones",
  field: "campo personalizado",
  download: "descarga",
  export: "exportación",
  gateway: "proveedor de pagos",
  hook: "notificación",
  mailAccount: "cuenta de correo",
  mailFilter: "filtro de correo",
  networkIssue: "incidente de red",
  optionGroup: "grupo de opciones",
  order: "pedido",
  plugin: "plugin",
  picture: "imagen",
  product: "producto",
  productGroup: "grupo de productos",
  projectStatus: "estado de proyectos",
  promotion: "promoción",
  quote: "presupuesto",
  registrar: "registrador",
  role: "rol",
  savedView: "vista",
  server: "servidor",
  serverGroup: "grupo de servidores",
  service: "servicio",
  store: "almacén de archivos",
  settings: "configuración",
  taskList: "lista de tareas",
  taxRule: "regla de impuestos",
  taxClass: "clase de impuestos",
  taxReturn: "declaración de impuestos",
  template: "plantilla de correo",
  ticketRule: "regla de solicitudes",
  ticketStatus: "estado de solicitudes",
  tld: "extensión de dominio",
  trackingLink: "enlace de seguimiento",
  formerAddress: "enlace antiguo",
  bundle: "paquete",
  user: "persona",
};

const dailyTasks = ({ list }: Format, tasks: ReadonlyArray<DailyTask>): string =>
  list(tasks.map((task) => vocabulary.dailyTask[task]));

/** Where a server is asked whether it works. */
const asked = ({ list }: Format, checks: ReadonlyArray<ServerCheck>): string =>
  list(checks.map((check) => vocabulary.serverPart[check]));

/** With what somebody signed in, if that is known. */
const signedInWith = ({ list }: Format, ways: ReadonlyArray<SignInWay>): string =>
  ways.length === 0 ? "" : ` (${list(ways.map((way) => vocabulary.signInWay[way]))})`;

/** With what somebody signed up, and which website had led them here. */
const signedUpWith = ({ host }: Format, { from, way }: SignUp): string => {
  const name = firstWay(way, vocabulary.signInWay);
  return from === null ? name : `${name}, a través de ${host(from)}`;
};

/** What somebody has mails about that concerns how they sign in. */
const noticed = ({ list }: Format, notices: ReadonlyArray<SignInNotice>): string =>
  notices.length === 0 ? "ninguna" : list(notices.map((notice) => vocabulary.signInNotice[notice]));

const allowed = (format: Format, permissions: ReadonlyArray<ContactPermission>) =>
  format.list(permissions.map((each) => vocabulary.contactPermission[each]));

/** The same for the key of an administrator and that of an account. */
const keyReplaced = ({ day }: Format, what: string, { name, until }: KeyReplaced): string =>
  `${what} ${name} sustituida; la anterior funciona hasta el ${day(until)}`;

export const activity: Messages["activity"] = (format, inWords) => ({
  DraftCreated: ({ total }) => `Borrador de factura de ${format.money(total)} creado`,
  DraftDeleted: ({ total }) => `Borrador de factura de ${format.money(total)} eliminado`,
  DraftEdited: () => "Borrador de factura modificado",
  DraftCancelled: () => "Borrador de factura anulado",
  InvoiceCreated: ({ invoice: number, total }) => `Factura ${number} de ${format.money(total)} creada`,
  InvoiceIssued: ({ invoice: number }) => `Factura ${number} emitida`,
  InvoiceOpened: ({ invoice: number }) => `Factura ${number} abierta`,
  InvoiceEdited: ({ invoice: number }) => `Factura ${number} modificada`,
  InvoiceReduced: ({ invoice: number }) => `Conceptos quitados de la factura ${number}`,
  InvoiceCancelled: ({ invoice: number }) => `Factura ${number} anulada`,
  InvoicePaid: ({ invoice: number }) => `Factura ${number} pagada`,
  LateFeeAdded: ({ invoice: number, fee }) =>
    `Recargo por demora de ${format.money(fee)} añadido a la factura ${number}`,
  InvoiceDeferred: ({ invoice: number, due }) => `Vencimiento de la factura ${number} aplazado al ${format.day(due)}`,
  InvoiceResent: ({ invoice: number }) => `Factura ${number} enviada de nuevo`,
  InvoiceWayChosen: ({ invoice: number, gateway }) =>
    gateway === ""
      ? `Proveedor de pagos de la factura ${number} quitado`
      : `Proveedor de pagos de la factura ${number} elegido: ${gateway}`,
  GatewayReplaced: ({ former, gateway }) =>
    gateway === ""
      ? `Proveedor de pagos ${former} abandonado, sin sustituto`
      : `Proveedor de pagos ${former} sustituido por ${gateway}`,
  InvoiceReplaced: ({ invoice: number, by }) => `Factura ${number} sustituida por ${by}`,
  InvoiceHeld: ({ invoice: number, hold }) => `Factura ${number} puesta en espera: ${vocabulary.hold[hold]}`,
  ChargeOrdered: ({ invoice: number }) => `Cobro de la factura ${number} iniciado`,
  SuspensionOrdered: ({ invoice: number }) => `Suspensión de los servicios de la factura ${number} iniciada`,
  InvoiceReleased: ({ invoice: number }) => `Espera de la factura ${number} finalizada`,
  InvoiceReopened: ({ invoice: number }) => `Factura ${number} reabierta`,
  CreditNoteIssued: ({ invoice: number, note, total }) =>
    `Factura rectificativa ${note} de ${format.money(total)} emitida para la factura ${number}`,
  DebitNoteIssued: ({ invoice: number, note, total }) =>
    `Nota de débito ${note} de ${format.money(total)} emitida para la factura ${number}`,
  PaymentStruck: ({ invoice: number, amount, reference }) =>
    `Pago ${reference} de ${format.money(amount)} de la factura ${number} anulado`,
  NumberAdvanced: ({ document, number }) => `Número siguiente fijado: ${vocabulary.documentKind[document]} ${number}`,
  PaymentReceived: ({ invoice: number, amount, gateway, reference }) =>
    `Pago de ${format.money(amount)} recibido para la factura ${number} (${gateway}, ${reference})`,
  CreditUsed: ({ invoice: number, amount }) => `${format.money(amount)} de la factura ${number} pagados con saldo`,
  PaymentRefunded: ({ invoice: number, amount, reference }) =>
    `Importe de ${format.money(amount)} del pago ${reference} de la factura ${number} reembolsado`,
  PaymentCredited: ({ invoice: number, amount, reference }) =>
    `Importe de ${format.money(amount)} del pago ${reference} de la factura ${number} convertido en saldo`,
  PaymentBegun: ({ invoice: number, gateway, amount }) =>
    `Pago de ${format.money(amount)} de la factura ${number} iniciado (${gateway})`,
  PaymentFailed: ({ invoice: number, gateway, reason }) =>
    `Pago de la factura ${number} fallido (${gateway}): ${reason}`,
  ChargeFailed: ({ invoice: number, gateway, method, amount, reason }) =>
    `Cobro de ${format.money(amount)} de la factura ${number} fallido (${gateway}${method === "" ? "" : `, ${method}`}): ${reason}`,
  RefundFailed: ({ gateway, payment, refund, reason }) =>
    `Reembolso ${refund} del pago ${payment} fallido (${gateway}): ${reason}`,
  MoneyReceived: ({ amount, gateway, reference }) =>
    `Pago de ${format.money(amount)} recibido sin factura (${gateway}, ${reference})`,
  MoneyPaidOut: ({ amount, gateway, reference }) =>
    `Pago de ${format.money(amount)} enviado al cliente (${gateway}, ${reference})`,
  MoneyReturned: ({ amount, reference }) =>
    `Importe de ${format.money(amount)} del pago ${reference} sin factura reembolsado`,
  MoneyStruck: ({ amount, reference }) => `Importe de ${format.money(amount)} de la transacción ${reference} anulado`,
  TransactionEdited: ({ reference }) => `Transacción ${reference} modificada`,
  BankStatementRead: ({ account, count }) =>
    plural(format.count(count), {
      one: `Extracto bancario de ${account} importado: ${format.number(count)} pago nuevo`,
      many: `Extracto bancario de ${account} importado: ${format.number(count)} de pagos nuevos`,
      other: `Extracto bancario de ${account} importado: ${format.number(count)} pagos nuevos`,
    }),
  BankEntriesIgnored: ({ count }) =>
    plural(format.count(count), {
      one: `${format.number(count)} pago bancario ignorado`,
      many: `${format.number(count)} de pagos bancarios ignorados`,
      other: `${format.number(count)} pagos bancarios ignorados`,
    }),
  BankEntriesReopened: ({ count }) =>
    plural(format.count(count), {
      one: `${format.number(count)} pago bancario reabierto`,
      many: `${format.number(count)} de pagos bancarios reabiertos`,
      other: `${format.number(count)} pagos bancarios reabiertos`,
    }),
  DebitFileMade: ({ amount, count, name }) =>
    plural(format.count(count), {
      one: `Archivo de domiciliaciones ${name} creado: ${format.number(count)} domiciliación bancaria, ${format.money(amount)}`,
      many: `Archivo de domiciliaciones ${name} creado: ${format.number(count)} de domiciliaciones bancarias, ${format.money(amount)}`,
      other: `Archivo de domiciliaciones ${name} creado: ${format.number(count)} domiciliaciones bancarias, ${format.money(amount)}`,
    }),
  DebitFileHandedIn: ({ name }) => `Archivo de domiciliaciones ${name} entregado al banco`,
  DebitFileWithdrawn: ({ name }) => `Archivo de domiciliaciones ${name} descartado`,
  InvoicesGathered: ({ amount, invoices }) =>
    `Facturas ${format.list(invoices)} reunidas en un solo pago de ${format.money(amount)}`,
  PaymentLinkMade: ({ amount, invoices, recipient, until }) =>
    recipient === null
      ? `Enlace de pago para ${format.list(invoices)} creado: ${format.money(amount)}, válido hasta el ${format.day(until)}`
      : `Enlace de pago para ${format.list(invoices)} enviado a ${recipient}: ${format.money(amount)}, válido hasta el ${format.day(until)}`,
  PaymentLinkWithdrawn: ({ invoices, recipient }) =>
    recipient === null
      ? `Enlace de pago para ${format.list(invoices)} invalidado`
      : `Enlace de pago para ${format.list(invoices)} enviado a ${recipient} invalidado`,
  MethodLinkSent: ({ recipient, until }) =>
    `Enlace para añadir un método de pago enviado a ${recipient}, válido hasta el ${format.day(until)}`,
  MethodLinkWithdrawn: ({ recipient }) => `Enlace para añadir un método de pago enviado a ${recipient} invalidado`,
  PaymentReminded: ({ amount, invoices }) =>
    `Recordatorio de ${format.list(invoices)} enviado: ${format.money(amount)} por pagar`,
  PaymentMissing: ({ invoice: number }) => `Pago de la factura ${number} no recibido a tiempo`,
  CreditAdjusted: ({ amount, note }) => `Saldo ajustado en ${format.money(amount)}: ${note}`,
  StatementSent: ({ span }) => `Extracto de la cuenta enviado: ${format.span(span)}`,
  StatementSendingChosen: ({ every }) =>
    every === null
      ? "Envío periódico de extractos de la cuenta desactivado"
      : every === "monthly"
        ? "Envío mensual de extractos de la cuenta activado"
        : "Envío trimestral de extractos de la cuenta activado",
  CustomerDataExported: ({ parts }) =>
    `Datos de la cuenta exportados: ${format.list(parts.map((part) => vocabulary.dataPart[part]))}`,
  CustomerDataSent: ({ parts, until }) =>
    `Copia de los datos disponible hasta el ${format.day(until)}: ${format.list(parts.map((part) => vocabulary.dataPart[part]))}`,
  PayMethodKept: ({ label }) => `Método de pago ${label} guardado`,
  PayMethodsArranged: ({ methods }) => `Orden de los métodos de pago cambiado: ${format.list(methods)}`,
  ChargingChosen: () => "Forma de cobro de las facturas cambiada",
  PayMethodRemoved: ({ label }) => `Método de pago ${label} eliminado`,
  PayMethodChanged: ({ label }) => `Método de pago ${label} modificado`,
  PayMethodLapsed: ({ label }) => `Método de pago ${label} eliminado: ya no admite cobros`,
  DisputeOpened: ({ reference, payment, amount }) =>
    `Importe de ${format.money(amount)} del pago ${payment} disputado por el cliente (${reference})`,
  DisputeChanged: ({ reference, state }) => `Disputa ${reference}: ${vocabulary.disputeState[state]}`,
  DeliveryChanged: ({ correction, invoice: number, state }) =>
    correction === null
      ? `Factura ${number} por Peppol: ${vocabulary.deliveryState[state]}`
      : `${vocabulary.documentKind[correction.kind]} ${correction.number} de la factura ${number} por Peppol: ${vocabulary.deliveryState[state]}`,
  DocumentSubmitted: ({ correction, invoice: number, program }) =>
    correction === null
      ? `Factura ${number} registrada en ${program}`
      : `${vocabulary.documentKind[correction.kind]} ${correction.number} de la factura ${number} registrada en ${program}`,
  PaymentSubmitted: ({ amount, invoice: number, program, reference }) =>
    `Pago ${reference} de la factura ${number} registrado en ${program}: ${format.money(amount)}`,
  DocumentCleared: ({ correction, invoice: number, state, system }) =>
    correction === null
      ? `Factura ${number} en ${system}: ${vocabulary.clearanceState[state]}`
      : `${vocabulary.documentKind[correction.kind]} ${correction.number} de la factura ${number} en ${system}: ${vocabulary.clearanceState[state]}`,
  SupplierInvoiceReceived: ({ kind, number, source, supplier, total }) =>
    `Documento de ${supplier} recibido a través de ${source}: ${vocabulary.documentKind[kind]} ${number}, ${format.money(total)}`,
  SupplierInvoiceForwarded: ({ kind, number, supplier, to }) =>
    `Documento de ${supplier} reenviado a ${to}: ${vocabulary.documentKind[kind]} ${number}`,
  EarlierDocumentsSubmitted: ({ count, program, since }) =>
    plural(format.count(count), {
      one: `${format.number(count)} documento desde el ${format.day(since)} enviado a ${program}`,
      many: `${format.number(count)} de documentos desde el ${format.day(since)} enviados a ${program}`,
      other: `${format.number(count)} documentos desde el ${format.day(since)} enviados a ${program}`,
    }),
  DisputeAnswered: ({ reference, isSubmitted }) =>
    isSubmitted ? `Pruebas de la disputa ${reference} enviadas` : `Pruebas de la disputa ${reference} guardadas`,
  DisputeAccepted: ({ reference }) => `Disputa ${reference} abandonada`,
  OrderPlaced: ({ order }) => `Pedido ${order} realizado`,
  OrderAccepted: ({ order }) => `Pedido ${order} aceptado`,
  OrderAssessed: ({ order, score, isHeld }) =>
    isHeld
      ? `Pedido ${order} sometido al control de fraude: ${format.number(score)} de 100, a la espera del personal`
      : `Pedido ${order} sometido al control de fraude: ${format.number(score)} de 100, sin objeciones`,
  OrderHeld: ({ order }) => `Pedido ${order} a la espera del personal según las reglas de pedidos sospechosos`,
  OrderCancelled: ({ cause, order }) =>
    cause === undefined ? `Pedido ${order} cancelado` : `Pedido ${order} cancelado: ${vocabulary.refusalReason[cause]}`,
  OrderMarkedFraud: ({ order }) => `Pedido ${order} marcado como fraudulento`,
  OrderReopened: ({ order }) => `Pedido ${order} marcado de nuevo como pendiente`,
  OrderNoted: ({ order }) => `Notas del pedido ${order} modificadas`,
  OrderLabelled: ({ order, label }) =>
    label === null ? `Etiqueta quitada del pedido ${order}` : `Etiqueta “${label}” añadida al pedido ${order}`,
  OrderLabelsSaved: ({ labels }) =>
    labels.length === 0
      ? "Todas las etiquetas de pedidos eliminadas"
      : `Etiquetas de pedidos modificadas: ${format.list(labels)}`,
  OrderReferred: ({ order, affiliate }) => `Pedido ${order} atribuido a la cuenta de afiliado ${affiliate}`,
  OrderNotReferred: ({ order }) => `Cuenta de afiliado quitada del pedido ${order}`,
  OrderCredited: ({ invoice: number, order, amount }) =>
    `Importe de ${format.money(amount)} de la factura ${number} convertido en saldo: pedido ${order} cancelado`,
  OrderBegun: ({ order }) => `Pedido ${order} iniciado tras el plazo de desistimiento`,
  BeginningAsked: ({ order }) => `Inicio del pedido ${order} solicitado para antes del fin del plazo de desistimiento`,
  ContractWithdrawn: ({ amount, order }) =>
    `Desistimiento del contrato del pedido ${order}; ${format.money(amount)} por reembolsar`,
  ServiceEdited: ({ changes, service }) =>
    different(inWords, `Servicio ${service} modificado`, ({ field }) => vocabulary.serviceField[field], changes),
  ServicePasswordShown: ({ service }) => `Contraseña del servicio ${service} consultada`,
  ConsoleOpened: ({ service }) => `Consola de ${service} abierta`,
  DeedDone: ({ deed, service }) => `${inWords(deed)}: ${service}`,
  PluginDeedDone: ({ deed, page }) => `“${inWords(deed)}” ejecutado en “${inWords(page)}”`,
  ServiceFieldPasswordShown: ({ field, service }) => `Contraseña en “${field}” del servicio ${service} consultada`,
  MailboxMade: ({ service, address }) => `Buzón ${address} del servicio ${service} creado`,
  MailboxChanged: ({ service, address }) => `Buzón ${address} del servicio ${service} modificado`,
  MailboxRemoved: ({ service, address }) => `Buzón ${address} del servicio ${service} eliminado`,
  SiteForwardsChanged: ({ service }) => `Reenvíos de correo del servicio ${service} modificados`,
  CertificateOrdered: ({ names, service }) => `Certificado para ${format.list(names)} solicitado: ${service}`,
  CertificateIssued: ({ names, service }) => `Certificado para ${format.list(names)} emitido: ${service}`,
  CertificateInstalled: ({ names, service }) => `Certificado para ${format.list(names)} instalado: ${service}`,
  CertificateRefused: ({ names, service }) => `Certificado para ${format.list(names)} no emitido: ${service}`,
  CertificateGivenUp: ({ names, service }) =>
    `Solicitud del certificado para ${format.list(names)} retirada: ${service}`,
  CertificateKeyShown: ({ names, service }) =>
    `Clave del certificado para ${format.list(names)} consultada: ${service}`,
  SiteBackupOrdered: ({ service }) => `Copia de seguridad del servicio ${service} solicitada`,
  SiteBackupFailed: ({ service }) => `Copia de seguridad del servicio ${service} fallida`,
  SiteRestoreOrdered: ({ madeAt, service }) =>
    `Restauración del servicio ${service} desde la copia de seguridad del ${format.moment(madeAt)} solicitada`,
  SiteThingMade: ({ name, service, tool }) =>
    `Creación en el servicio ${service}: ${vocabulary.siteTool[tool]} ${name}`,
  SiteThingChanged: ({ name, service, tool }) =>
    `Cambio en el servicio ${service}: ${vocabulary.siteTool[tool]} ${name}`,
  SiteThingRemoved: ({ name, service, tool }) =>
    `Eliminación en el servicio ${service}: ${vocabulary.siteTool[tool]} ${name}`,
  SiteThingEntered: ({ name, service, tool }) =>
    `Acceso en el servicio ${service}: ${vocabulary.siteTool[tool]} ${name}`,
  SshKeyAdded: ({ fingerprint, name, service }) => `Clave SSH ${name} (${fingerprint}) añadida al servicio ${service}`,
  SshKeyRemoved: ({ fingerprint, name, service }) =>
    `Clave SSH ${name} (${fingerprint}) eliminada del servicio ${service}`,
  SiteBackupDownloaded: ({ file, service }) => `Archivo ${file} del servicio ${service} descargado`,
  SiteBackupRemoved: ({ madeAt, service }) => `Copia del ${format.moment(madeAt)} del servicio ${service} eliminada`,
  SiteRestored: ({ madeAt, service }) =>
    `Servicio ${service} restaurado desde la copia de seguridad del ${format.moment(madeAt)}`,
  SiteRestoreFailed: ({ madeAt, service }) =>
    `Servicio ${service} no restaurado desde la copia de seguridad del ${format.moment(madeAt)}`,
  RelocationOrdered: ({ from, service, startsAt, to }) =>
    `Traslado del servicio ${service} de ${from} a ${to} programado para el ${format.instant(startsAt)}`,
  ServiceRelocated: ({ from, service, to }) => `Servicio ${service} trasladado del servidor ${from} al servidor ${to}`,
  RelocationFailed: ({ from, service, to }) => `Servicio ${service} no trasladado de ${from} a ${to}`,
  RelocationCancelled: ({ from, service, to }) => `Traslado del servicio ${service} de ${from} a ${to} cancelado`,
  FormerAccountDeleted: ({ server, service }) => `Cuenta anterior del servicio ${service} eliminada en ${server}`,
  UnmatchedMailChanged: ({ service }) =>
    `Tratamiento del correo a direcciones desconocidas del servicio ${service} modificado`,
  SiteRedirectsChanged: ({ service }) => `Redirecciones web del servicio ${service} modificadas`,
  IpAddressGiven: ({ ip, service }) => `Dirección IP ${ip} asignada al servicio ${service}`,
  IpAddressReturned: ({ ip, service }) => `Dirección IP ${ip} retirada del servicio ${service}`,
  ConnectionsSwitched: ({ connection, isOpen, service }) =>
    `${isOpen ? "Permitidas" : "Bloqueadas"} para el servicio ${service}: ${vocabulary.machineConnection[connection]}`,
  AddressNamed: ({ address, name, service }) =>
    name === null
      ? `DNS inverso de ${address} del servicio ${service} restablecido`
      : `DNS inverso de ${address} del servicio ${service} cambiado a ${name}`,
  ServiceSetUp: ({ service }) => `Servicio ${service} activado`,
  ServiceSuspended: ({ service }) => `Servicio ${service} suspendido`,
  ServiceUnsuspended: ({ service }) => `Servicio ${service} reactivado`,
  ServiceTerminated: ({ service }) => `Servicio ${service} eliminado`,
  ServiceChanged: ({ service }) => `Plan del servicio ${service} cambiado en su panel`,
  ServicePasswordChanged: ({ service }) => `Contraseña del servicio ${service} cambiada`,
  PanelEntered: ({ service }) => `Inicio de sesión en el panel del servicio ${service}`,
  ServiceUserChanged: ({ service }) => `Servicio ${service} trasladado a su nuevo usuario en el panel`,
  MachineStarted: ({ service }) => `Máquina del servicio ${service} encendida`,
  MachineShutDown: ({ service }) => `Máquina del servicio ${service} apagada`,
  MachineRestarted: ({ service }) => `Máquina del servicio ${service} reiniciada`,
  MachineReinstalled: ({ service }) => `Máquina del servicio ${service} reinstalada`,
  ForwardConsentAsked: ({ to }) => `Consentimiento para el reenvío de correo solicitado a ${to}`,
  ForwardConsentGiven: ({ by }) => `Reenvío de correo aceptado por ${by}`,
  ForwardConsentDeclined: ({ by }) => `Reenvío de correo rechazado por ${by}`,
  LicenseReleased: ({ service }) => `Licencia del servicio ${service} liberada de su sitio`,
  LicenseKeyReplaced: ({ service }) => `Clave de licencia del servicio ${service} sustituida`,
  PassGiven: ({ service, to, until }) =>
    `Enlace al panel de control de ${service} enviado a ${to}, válido hasta el ${format.moment(until)}`,
  PassWithdrawn: ({ service, to }) => `Acceso de ${to} al panel de control de ${service} retirado`,
  PassUsed: ({ by, service }) => `Inicio de sesión en el panel de control de ${service} con el enlace para ${by}`,
  CancellationRequested: ({ endsOn, service }) => `Fin del servicio ${service} fijado para el ${format.day(endsOn)}`,
  CancellationDismissed: ({ service }) => `Cancelación del servicio ${service} retirada`,
  UsageLimitSet: ({ limit, service }) =>
    limit === null
      ? `Límite de consumo del servicio ${service} quitado`
      : `Consumo del servicio ${service} limitado a ${format.money(limit)} al mes`,
  UsageReported: ({ service }) => `Consumo del servicio ${service} comunicado`,
  DueDayMoved: ({ service, due }) => `Servicio ${service} facturado hasta su nuevo vencimiento, el ${format.day(due)}`,
  UpgradeApplied: ({ service }) => `Plan del servicio ${service} cambiado`,
  ChangePlanned: ({ service, startsOn }) =>
    `Cambio de plan del servicio ${service} programado a partir del ${format.day(startsOn)}`,
  ChangeWithdrawn: ({ service }) => `Cambio del servicio ${service} retirado`,
  ServiceTakenOver: ({ service }) => `Servicio ${service} importado desde su servidor`,
  ServiceLost: ({ service }) => `Servicio ${service} finalizado: sin cuenta en su servidor`,
  UnenteredHidden: ({ names }) => `Elementos por añadir ocultados: ${format.list(names)}`,
  UnenteredShown: ({ names }) => `Elementos por añadir mostrados de nuevo: ${format.list(names)}`,
  ServiceCorrected: ({ service }) => `Servicio ${service} actualizado desde su servidor`,
  ServiceEntered: ({ service }) => `Servicio ${service} añadido manualmente`,
  ServiceHandedOver: ({ service, from, to }) => `Servicio ${service} traspasado de ${from} a ${to}`,
  PricesChanged: ({ of, count, day }) =>
    of === "Services"
      ? plural(format.count(count), {
          one: `Precio nuevo de ${format.number(count)} servicio programado a partir del ${format.day(day)}`,
          many: `Precios nuevos de ${format.number(count)} de servicios programados a partir del ${format.day(day)}`,
          other: `Precios nuevos de ${format.number(count)} servicios programados a partir del ${format.day(day)}`,
        })
      : plural(format.count(count), {
          one: `Precio nuevo de ${format.number(count)} dominio programado a partir del ${format.day(day)}`,
          many: `Precios nuevos de ${format.number(count)} de dominios programados a partir del ${format.day(day)}`,
          other: `Precios nuevos de ${format.number(count)} dominios programados a partir del ${format.day(day)}`,
        }),
  PriceChangeWithdrawn: ({ of, count, day }) =>
    of === "Services"
      ? plural(format.count(count), {
          one: `Precio nuevo de ${format.number(count)} servicio a partir del ${format.day(day)} retirado`,
          many: `Precios nuevos de ${format.number(count)} de servicios a partir del ${format.day(day)} retirados`,
          other: `Precios nuevos de ${format.number(count)} servicios a partir del ${format.day(day)} retirados`,
        })
      : plural(format.count(count), {
          one: `Precio nuevo de ${format.number(count)} dominio a partir del ${format.day(day)} retirado`,
          many: `Precios nuevos de ${format.number(count)} de dominios a partir del ${format.day(day)} retirados`,
          other: `Precios nuevos de ${format.number(count)} dominios a partir del ${format.day(day)} retirados`,
        }),
  DomainEdited: ({ changes, domain }) =>
    different(
      inWords,
      `Dominio ${format.host(domain)} modificado`,
      ({ field }) => vocabulary.domainField[field],
      changes,
    ),
  TransferPrepared: ({ domain }) => `Código de transferencia de ${format.host(domain)} añadido`,
  DomainEntered: ({ domain }) => `Dominio ${format.host(domain)} añadido manualmente`,
  DomainHandedOver: ({ domain, from, to }) => `Dominio ${format.host(domain)} traspasado de ${from} a ${to}`,
  DomainRenewedByOther: ({ domain, until }) =>
    `Dominio ${format.host(domain)} renovado hasta el ${format.day(until)}, pagado por otra persona`,
  DomainOffered: ({ domain, to, until }) =>
    `Dominio ${format.host(domain)} ofrecido a ${to} hasta el ${format.day(until)}`,
  DomainOfferWithdrawn: ({ domain, to }) => `Oferta del dominio ${format.host(domain)} a ${to} retirada`,
  DomainOfferDeclined: ({ domain, to }) => `Oferta del dominio ${format.host(domain)} rechazada: ${to}`,
  RegistrantSettled: ({ domain, isAgreed }) =>
    isAgreed
      ? `Cambio de titular de ${format.host(domain)} completado`
      : `Titular de ${format.host(domain)} conservado por falta de consentimiento`,
  DomainDifferenceSettled: ({ difference, domain, side }) => {
    const { found, recorded } = sidesOf(difference, { format, messages: { vocabulary } });
    const named = vocabulary.domainFact[difference._tag];
    return side === "registrar"
      ? `Datos del registrador aplicados al dominio ${format.host(domain)}: ${named}, ${found} en lugar de ${recorded}`
      : `Datos guardados del dominio ${format.host(domain)} conservados: ${named}, ${recorded} en lugar de ${found}`;
  },
  CodeLinkSent: ({ domain, to, until }) =>
    `Enlace al código de transferencia de ${format.host(domain)} enviado a ${to}, válido hasta el ${format.day(until)}`,
  CodeLinkWithdrawn: ({ domain, to }) =>
    `Enlace al código de transferencia de ${format.host(domain)} enviado a ${to} invalidado`,
  DomainOrderSent: ({ domain, to, work }) =>
    `Encargo enviado a ${to}: ${vocabulary.leftWork[work](format.host(domain))}`,
  DomainOrderCodeShown: ({ domain, to }) =>
    `Código de transferencia de ${format.host(domain)} consultado por ${to} con el enlace de un encargo`,
  DomainOrderDone: ({ by, domain, work }) =>
    `Encargo completado por ${by}: ${vocabulary.leftWork[work](format.host(domain))}`,
  DomainOrderDeclined: ({ by, domain, reason, work }) =>
    `Encargo rechazado por ${by}: ${vocabulary.leftWork[work](format.host(domain))}, ${reason}`,
  DomainActed: ({ domain, action }) =>
    ({
      register: `Dominio ${format.host(domain)} registrado`,
      transfer: `Transferencia de ${format.host(domain)} iniciada`,
      renew: `Dominio ${format.host(domain)} renovado`,
      sync: `Dominio ${format.host(domain)} sincronizado con su registrador`,
      nameservers: `Servidores de nombres de ${format.host(domain)} cambiados`,
      lock: `Dominio ${format.host(domain)} bloqueado contra transferencias`,
      unlock: `Dominio ${format.host(domain)} desbloqueado para transferencias`,
      authCode: `Código de transferencia de ${format.host(domain)} solicitado`,
      contacts: `Contactos de ${format.host(domain)} modificados`,
      verification: `Confirmación del correo electrónico solicitada a la persona titular de ${format.host(domain)}`,
      records: `Registros DNS de ${format.host(domain)} modificados`,
      forwards: `Reenvío de correo de ${format.host(domain)} modificado`,
      idProtection: `Protección de datos del titular de ${format.host(domain)} configurada`,
      hosts: `Servidores de nombres bajo ${format.host(domain)} modificados`,
      sign: `DNSSEC de ${format.host(domain)} activado`,
      unsign: `DNSSEC de ${format.host(domain)} desactivado`,
      recall: `Transferencia de ${format.host(domain)} detenida`,
      release: `Dominio ${format.host(domain)} transferido a otro registrador`,
      removal: `Eliminación de ${format.host(domain)} solicitada`,
    })[action],
  ZoneChanged: ({ domain, ...change }) => {
    const { named, way } = outlineOf(change);
    const what = listed(format, named);
    return {
      added: `Registros DNS de ${format.host(domain)} añadidos: ${what}`,
      removed: `Registros DNS de ${format.host(domain)} eliminados: ${what}`,
      changed: `Registros DNS de ${format.host(domain)} modificados: ${what}`,
    }[way];
  },
  RecordsCopied: ({ added, domain }) => {
    const what = listed(format, outlineOf({ added, removed: [] }).named);
    return `Registros DNS de ${format.host(domain)} copiados a su alojamiento web: ${what}`;
  },
  AutoRenewChanged: ({ domain, on }) =>
    `Renovación automática de ${format.host(domain)} ${on ? "activada" : "desactivada"}`,
  DomainExtraOrdered: ({ domain, extra }) =>
    `Complemento “${vocabulary.domainExtra[extra]}” contratado para ${format.host(domain)}`,
  DomainExtraEnded: ({ domain, endsOn, extra }) =>
    `Fin del complemento “${vocabulary.domainExtra[extra]}” de ${format.host(domain)} fijado para el ${format.day(endsOn)}`,
  DomainsDiffer: ({ domains }) =>
    `Diferencias encontradas en los registradores: ${plural(format.count(domains), { one: `${format.number(domains)} dominio`, many: `${format.number(domains)} de dominios`, other: `${format.number(domains)} dominios` })}`,
  AffiliateJoined: () => "Alta en el programa de afiliados",
  AffiliateCodeChanged: ({ from, to }) => `Código de afiliado cambiado de ${from} a ${to}`,
  SelfBillingAgreed: ({ isTaxed, taxNumber }) =>
    `Facturación por el destinatario aceptada, número fiscal ${taxNumber}, ${isTaxed ? "con impuesto" : "sin impuesto"}`,
  SelfBillingEnded: () => "Facturación por el destinatario finalizada",
  AffiliateStopped: () => "Cuenta de afiliado suspendida",
  AffiliateResumed: () => "Cuenta de afiliado reactivada",
  PayoutRequested: ({ account, amount, kind }) =>
    `Pago de ${format.money(amount)} a la cuenta bancaria ${account.ending} solicitado (${vocabulary.payoutSource[kind]})`,
  PayoutWithdrawn: ({ amount }) => `Petición de un pago de ${format.money(amount)} retirada`,
  CreditSentBack: ({ amount, invoice: number, note }) =>
    `Reembolso de ${format.money(amount)} de la factura rectificativa ${note} de la factura ${number} solicitado`,
  CreditNotSentBack: ({ amount, invoice: number, note }) =>
    `Reembolso de ${format.money(amount)} de la factura rectificativa ${note} de la factura ${number} rechazado`,
  PayoutDeclined: ({ amount, reason }) => `Petición de un pago de ${format.money(amount)} rechazada: ${reason}`,
  CommissionPaid: ({ amount }) => `Comisión de ${format.money(amount)} pagada como saldo`,
  CommissionApproved: ({ amount }) => `Comisión de ${format.money(amount)} aprobada`,
  CommissionReversed: ({ amount }) => `Comisión de ${format.money(amount)} anulada`,
  CommissionSettled: ({ amount, reference }) =>
    `Pago de comisiones de ${format.money(amount)} registrado (${reference})`,
  BillableAdded: ({ billable }) => `Concepto facturable “${billable}” añadido`,
  BillableEdited: ({ billable, cost }) =>
    cost === null
      ? `Concepto facturable “${billable}” modificado`
      : `Concepto facturable “${billable}” modificado: ${format.money(cost.before)} → ${format.money(cost.after)}`,
  BillableStopped: ({ billable }) => `Concepto facturable “${billable}” finalizado`,
  BillableDeleted: ({ billable }) => `Concepto facturable “${billable}” eliminado`,
  ExpenseAdded: ({ amount, expense, supplier }) => `Gasto “${expense}” de ${supplier} añadido: ${format.money(amount)}`,
  ExpenseEdited: ({ amount, expense, supplier }) =>
    `Gasto “${expense}” de ${supplier} cambiado: ${format.money(amount)}`,
  ExpenseDeleted: ({ amount, expense, supplier }) =>
    `Gasto “${expense}” de ${supplier} eliminado: ${format.money(amount)}`,
  ExpenseFileAdded: ({ expense, file }) => `${file} en el gasto “${expense}”`,
  ExpenseFileRemoved: ({ expense, file }) => `Archivo ${file} eliminado del gasto “${expense}”`,
  QuoteDelivered: ({ quote }) => `Presupuesto ${quote} enviado`,
  QuoteMade: ({ quote, recipient, until }) =>
    recipient === null
      ? `Presupuesto ${quote} creado para la persona titular de la cuenta, válido hasta el ${format.day(until)}`
      : `Presupuesto ${quote} enviado a ${recipient}, válido hasta el ${format.day(until)}`,
  QuoteTaken: ({ quote }) => `Presupuesto ${quote} incorporado a la cuenta`,
  QuoteMessaged: ({ quote }) => `Mensaje sobre el presupuesto ${quote} enviado`,
  QuoteChangeRequested: ({ quote }) => `Cambio del presupuesto ${quote} solicitado`,
  QuoteRenewalRequested: ({ quote }) => `Presupuesto ${quote} solicitado de nuevo`,
  QuoteAccepted: ({ quote, invoice: number }) => `Presupuesto ${quote} aceptado, factura ${number}`,
  QuoteOpened: ({ quote }) => `Presupuesto ${quote} abierto`,
  QuoteDeclined: ({ quote }) => `Presupuesto ${quote} rechazado`,
  CampaignMoved: ({ name, status }) => `Campaña “${name}”: ${vocabulary.campaignStatus[status]}`,
  QuoteHeld: ({ quote }) => `Presupuesto ${quote} puesto en espera`,
  QuoteWithdrawn: ({ quote }) => `Presupuesto ${quote} retirado`,
  ProjectCreated: ({ project }) => `Proyecto “${project}” creado`,
  ProjectEdited: ({ changes, project }) =>
    different(inWords, `Proyecto “${project}” modificado`, ({ field }) => vocabulary.projectField[field], changes),
  ProjectDeleted: ({ project }) => `Proyecto “${project}” eliminado`,
  TaskAdded: ({ project, projectTask: task }) => `Tarea “${task}” añadida al proyecto “${project}”`,
  TaskEdited: ({ project, projectTask: task }) => `Tarea “${task}” del proyecto “${project}” modificada`,
  TaskDone: ({ project, projectTask: task }) => `Tarea “${task}” del proyecto “${project}” marcada como terminada`,
  TaskReopened: ({ project, projectTask: task }) => `Tarea “${task}” del proyecto “${project}” marcada como pendiente`,
  TaskRemoved: ({ project, projectTask: task }) => `Tarea “${task}” del proyecto “${project}” eliminada`,
  TasksArranged: ({ project }) => `Tareas del proyecto “${project}” reordenadas`,
  TaskListTaken: ({ list, project }) => `Tareas de la lista “${list}” añadidas al proyecto “${project}”`,
  TimerStarted: ({ project }) => `Cronómetro iniciado en el proyecto “${project}”`,
  TimerStopped: ({ minutes, project }) =>
    `Cronómetro detenido en el proyecto “${project}” después de ${format.minutes(minutes)}`,
  TimeEntered: ({ minutes, project }) => `Trabajo de ${format.minutes(minutes)} registrado en el proyecto “${project}”`,
  TimeEdited: ({ project }) => `Tiempo trabajado en el proyecto “${project}” modificado`,
  TimeRemoved: ({ project }) => `Tiempo trabajado en el proyecto “${project}” eliminado`,
  TimeBilled: ({ amount, minutes, project }) =>
    `Trabajo de ${format.minutes(minutes)} en el proyecto “${project}” facturado por ${format.money(amount)}`,
  ProjectFileAdded: ({ file, project }) => `Archivo ${file} añadido al proyecto “${project}”`,
  ProjectFileRemoved: ({ file, project }) => `Archivo ${file} eliminado del proyecto “${project}”`,
  ProjectNoted: ({ project }) => `Mensaje enviado al personal en el proyecto “${project}”`,
  ProjectMessaged: ({ project }) => `Mensaje enviado al cliente en el proyecto “${project}”`,
  ProjectAnswered: ({ project }) => `Mensaje enviado en el proyecto “${project}”`,
  TaskConfirmed: ({ project, projectTask: task }) => `Tarea “${task}” del proyecto “${project}” confirmada`,
  TaskReturned: ({ project, projectTask: task }) => `Tarea “${task}” del proyecto “${project}” devuelta`,
  ProjectTicketLinked: ({ project, ticket }) => `Solicitud ${ticket} vinculada al proyecto “${project}”`,
  ProjectTicketUnlinked: ({ project, ticket }) => `Solicitud ${ticket} desvinculada del proyecto “${project}”`,
  ProjectInvoiceLinked: ({ invoice: number, project }) => `Factura ${number} vinculada al proyecto “${project}”`,
  ProjectInvoiceUnlinked: ({ invoice: number, project }) => `Factura ${number} desvinculada del proyecto “${project}”`,
  MessageSent: ({ subject, customers }) =>
    `Mensaje “${subject}” enviado a ${plural(format.count(customers), {
      one: `${format.number(customers)} cliente`,
      many: `${format.number(customers)} de clientes`,
      other: `${format.number(customers)} clientes`,
    })}`,
  MessageTakenBack: ({ subject }) => `Mensaje “${subject}” anulado antes de enviarse`,
  TicketOpened: ({ ticket }) => `Solicitud ${ticket} abierta`,
  TicketReplied: ({ ticket }) => `Solicitud ${ticket} respondida`,
  TicketNoted: ({ ticket }) => `Nota interna añadida a la solicitud ${ticket}`,
  TicketMailAdmitted: ({ sender, ticket }) => `Correo electrónico de ${sender} aceptado en la solicitud ${ticket}`,
  TicketMailDismissed: ({ sender, ticket }) => `Correo electrónico de ${sender} rechazado en la solicitud ${ticket}`,
  TicketEdited: ({ ticket, changes }) =>
    different(inWords, `Solicitud ${ticket} modificada`, ({ field }) => vocabulary.ticketField[field], changes),
  TicketFieldsChanged: ({ fields, ticket }) =>
    `Solicitud ${ticket} modificada: ${format.list(fields.map((name) => `“${name}”`))}`,
  TicketFieldPasswordShown: ({ field, ticket }) => `Contraseña en “${field}” de la solicitud ${ticket} consultada`,
  TicketDeleted: ({ ticket }) => `Solicitud ${ticket} eliminada`,
  TicketsMerged: ({ ticket, merged }) => `Unión de ${format.list(merged)} a la solicitud ${ticket}`,
  TicketsSeparated: ({ ticket, other }) => `Solicitud ${ticket} separada de ${other}`,
  TicketSplit: ({ ticket, into }) => `Mensajes de la solicitud ${ticket} trasladados a la nueva solicitud ${into}`,
  TicketRedacted: ({ ticket }) => `Texto tachado en la solicitud ${ticket}`,
  TicketMessageDeleted: ({ ticket }) => `Mensaje de la solicitud ${ticket} eliminado`,
  TicketRuled: ({ rule, ticket }) => `Regla “${rule}” aplicada a la solicitud ${ticket}`,
  TicketReplyDue: ({ ticket }) => `Recordatorio al personal enviado: respuesta pendiente a la solicitud ${ticket}`,
  TicketPlanned: ({ ticket }) => `Acción para la solicitud ${ticket} programada`,
  TicketPlanSettled: ({ state, ticket }) =>
    ({
      done: `Acción programada para la solicitud ${ticket} realizada`,
      dropped: `Acción programada para la solicitud ${ticket} cancelada`,
      unmet: `Acción programada para la solicitud ${ticket} no realizada: condiciones no cumplidas`,
      failed: `Acción programada para la solicitud ${ticket} fallida`,
    })[state],
  TicketJudged: ({ ticket }) => `Atención en la solicitud ${ticket} valorada`,
  TicketLinkSent: ({ ticket }) => `Nuevo enlace a la solicitud ${ticket} enviado`,
  TicketsClaimed: ({ tickets }) => `Solicitudes anteriores añadidas a la cuenta: ${format.list(tickets)}`,
  TicketClosed: ({ ticket }) => `Solicitud ${ticket} cerrada`,
  TicketReopened: ({ ticket }) => `Solicitud ${ticket} reabierta`,
  AccountCreated: ({ signUp }) =>
    signUp === undefined ? "Cuenta creada" : `Cuenta creada (${signedUpWith(format, signUp)})`,
  AccountClosed: () => "Cuenta cerrada",
  ClosurePlanned: ({ closesOn, erasesOn }) =>
    erasesOn === null
      ? `Cierre de la cuenta fijado para el ${format.day(closesOn)}`
      : `Cierre de la cuenta fijado para el ${format.day(closesOn)}; borrado definitivo de los datos, el ${format.day(erasesOn)}`,
  ClosureWithdrawn: () => "Cierre de la cuenta cancelado",
  DataRequested: ({ dueOn, kind }) =>
    `Petición sobre los datos recibida: ${vocabulary.dataRequestKind[kind]}; respuesta a más tardar el ${format.day(dueOn)}`,
  DataRequestWithdrawn: ({ kind }) => `Petición sobre los datos retirada: ${vocabulary.dataRequestKind[kind]}`,
  DataRequestAnswered: ({ isGranted, kind }) =>
    `Petición sobre los datos ${isGranted ? "respondida" : "rechazada"}: ${vocabulary.dataRequestKind[kind]}`,
  DataRequestPostponed: ({ kind, until }) =>
    `Petición sobre los datos aplazada al ${format.day(until)}: ${vocabulary.dataRequestKind[kind]}`,
  ErasurePlanned: ({ day }) =>
    day === null
      ? "Fecha del borrado definitivo del cliente quitada"
      : `Borrado definitivo del cliente fijado para el ${format.day(day)}`,
  CustomerErased: () => "Datos del cliente borrados definitivamente; registros contables conservados",
  CustomersMerged: ({ from }) => `Cuenta ${from} unida a esta`,
  CustomersSplit: ({ from }) => `Cuenta separada de nuevo de ${from}`,
  DuplicateIgnored: () => "Posible duplicado de otra cuenta descartado",
  DuplicateRestored: () => "Posible duplicado de otra cuenta mostrado de nuevo",
  AccountMarked: ({ status }) =>
    ({ active: "Cliente marcado como activo", inactive: "Cliente marcado como inactivo" })[status],
  AccountEntered: () => "Cambio a esta cuenta",
  AccountJoined: () => "Invitación a la cuenta aceptada",
  AccountLeft: () => "Salida de la cuenta",
  InvitationDeclined: ({ name }) => `Invitación rechazada: ${name}`,
  InvitationWanted: ({ name }) => `Nueva invitación solicitada: ${name}`,
  PermissionsRequested: ({ name, permissions }) => `Permisos solicitados por ${name}: ${allowed(format, permissions)}`,
  PermissionsGranted: ({ name, permissions, until }) =>
    until === null
      ? `Permisos concedidos a ${name}: ${allowed(format, permissions)}`
      : `Permisos concedidos a ${name} hasta el ${format.instant(until)}: ${allowed(format, permissions)}`,
  PermissionsDeclined: ({ name }) => `Permisos denegados a ${name}`,
  PermissionsEnded: ({ name }) => `Permisos temporales de ${name} finalizados`,
  AccountOffered: ({ name, until }) => `Cuenta ofrecida a ${name} hasta el ${format.day(until)}`,
  OfferWithdrawn: ({ name }) => `Oferta de la cuenta a ${name} retirada`,
  OfferDeclined: ({ name }) => `Oferta de la cuenta rechazada: ${name}`,
  OwnerChanged: ({ owner }) => `Cuenta traspasada a ${owner}`,
  ProfileChanged: ({ changes }) =>
    different(inWords, "Datos de la cuenta modificados", ({ field }) => vocabulary.profileField[field], changes),
  TermChanged: ({ on, term }) =>
    on ? `Condición acordada: ${vocabulary.term[term]}` : `Condición retirada: ${vocabulary.term[term]}`,
  GroupChanged: ({ group }) =>
    group === null ? "Cliente quitado de su grupo" : `Cliente añadido al grupo de clientes ${group}`,
  FieldPasswordShown: ({ field }) => `Contraseña en “${field}” consultada`,
  PayerChanged: ({ payer }) =>
    payer === null ? "Facturas de nuevo a nombre del cliente" : `Facturas a nombre de ${payer}`,
  MailsChosen: () => "Selección de correos electrónicos que se reciben modificada",
  CreditUseChosen: ({ isAutomatic }) =>
    isAutomatic ? "Uso del saldo para facturas nuevas activado" : "Uso del saldo para facturas nuevas desactivado",
  ReceivingChosen: () => "Forma de recibir las facturas cambiada",
  ConsentGiven: ({ choice, words }) => {
    const said =
      choice === "all"
        ? "Consentimiento dado para novedades y ofertas"
        : "Consentimiento dado para novedades y ofertas una vez por trimestre";
    return words === null ? said : `${said}: “${words}”`;
  },
  ConsentWithdrawn: ({ list }) =>
    list === undefined
      ? "Consentimiento para novedades y ofertas retirado"
      : `Consentimiento para novedades y ofertas retirado al darse de baja en ${list}`,
  MailingListOrdered: ({ list }) => `Comparación de los clientes con ${list} iniciada`,
  EmailChanged: ({ email }) => `Dirección de correo electrónico cambiada a ${email}`,
  EmailChangeRequested: ({ email }) => `Cambio de la dirección de correo electrónico a ${email} solicitado`,
  EmailRestored: ({ email }) => `Dirección de correo electrónico ${email} restablecida`,
  EmailVerified: () => "Dirección de correo electrónico confirmada",
  TaxIdConfirmed: ({ taxId }) => `Número ${taxId} confirmado por la autoridad fiscal`,
  TaxIdUnknown: ({ taxId }) => `Número ${taxId} desconocido para la autoridad fiscal`,
  PasswordChanged: () => "Contraseña cambiada",
  PasswordRemoved: () => "Contraseña quitada",
  MailCodesAllowed: () => "Códigos por correo electrónico para iniciar sesión activados",
  MailCodesForbidden: () => "Códigos por correo electrónico para iniciar sesión desactivados",
  SignInNoticesChosen: ({ notices }) => `Notificaciones de inicio de sesión modificadas: ${noticed(format, notices)}`,
  PersonConfirmed: () => "Identidad confirmada de nuevo",
  PasswordResetRequested: () => "Restablecimiento de la contraseña solicitado",
  TotpEnabled: () => "Aplicación de autenticación configurada",
  TotpDisabled: () => "Aplicación de autenticación quitada",
  PasskeyAdded: ({ name }) => `Llave de acceso ${name} añadida`,
  PasskeyRemoved: ({ name }) => `Llave de acceso ${name} eliminada`,
  SecondStepAdded: ({ name }) => `Segundo paso ${name} añadido`,
  SecondStepRemoved: ({ name }) => `Segundo paso ${name} eliminado`,
  RecoveryCodesRenewed: () => "Nuevos códigos de recuperación creados",
  RecoveryCodeUsed: () => "Código de recuperación usado",
  SecondStepsRemoved: () => "Inicio de sesión en dos pasos desactivado",
  LetIn: ({ device: from }) => `Inicio de sesión desde otro dispositivo aprobado: ${device(from)}`,
  LetInRefused: ({ device: from }) => `Inicio de sesión rechazado: ${device(from)}`,
  SecondStepsEnding: ({ reason }) => `Fin del inicio de sesión en dos pasos programado: ${reason}`,
  SecondStepsKept: () => "Inicio de sesión en dos pasos conservado",
  SignedIn: ({ device: from, ways }) => `Inicio de sesión: ${device(from)}${signedInWith(format, ways)}`,
  SignInFailed: ({ device: from, guessed }) =>
    `Inicio de sesión fallido: ${device(from)} (${vocabulary.guessed[guessed]})`,
  SessionsEnded: ({ name, sessions }) =>
    plural(format.count(sessions), {
      one: `${format.number(sessions)} sesión de ${name} cerrada`,
      many: `${format.number(sessions)} de sesiones de ${name} cerradas`,
      other: `${format.number(sessions)} sesiones de ${name} cerradas`,
    }),
  EntryLinkMade: ({ name }) => `Enlace de inicio de sesión para ${name} creado`,
  PhonePinMade: () => "PIN telefónico creado",
  IdentityConnected: ({ name }) => `Cuenta de ${name} vinculada`,
  IdentityDisconnected: ({ name }) => `Cuenta de ${name} desvinculada`,
  ApplicationAllowed: ({ name }) => `Aplicación ${name} permitida`,
  ApplicationWithdrawn: ({ name }) => `Acceso de ${name} retirado`,
  ApplicationSecretRenewed: ({ name }) => `Secreto de ${name} renovado`,
  ApiKeyReplaced: (replaced) => keyReplaced(format, "Clave de API", replaced),
  AccountKeyReplaced: (replaced) => keyReplaced(format, "Clave de API de la cuenta", replaced),
  SecretReplaced: ({ name, secret }) => `Dato secreto “${secret}” de ${name} sustituido`,
  SigningKeyReplaced: () => "Clave de firma para aplicaciones sustituida",
  CalendarShared: () => "Dirección iCal del calendario creada",
  CalendarUnshared: () => "Dirección iCal del calendario invalidada",
  ColleagueLeft: ({ name }) => `Cuenta de ${name} bloqueada`,
  SiteClosingPlanned: ({ endsAt, startsAt }) =>
    endsAt === null
      ? `Cierre de las páginas programado a partir del ${format.instant(startsAt)}`
      : `Cierre de las páginas programado: ${format.instants({ from: startsAt, until: endsAt })}`,
  SiteClosingDropped: ({ startsAt }) =>
    `Cierre de las páginas programado para el ${format.instant(startsAt)} cancelado`,
  SiteOpened: () => "Páginas abiertas para los clientes",
  ColleagueLeaving: ({ at, name }) => `Bloqueo de la cuenta de ${name} programado para el ${format.instant(at)}`,
  ColleagueStays: ({ name }) => `Bloqueo de la cuenta de ${name} cancelado`,
  ColleagueReturned: ({ name }) => `Cuenta de ${name} desbloqueada`,
  ColleagueArrived: ({ role, service }) => `Primer inicio de sesión con ${service}, con el rol ${role}`,
  RoleGivenByService: ({ role, service }) => `Rol ${role} recibido de ${service}`,
  EmergencyAccountSet: ({ name, on }) =>
    on
      ? `Cuenta de ${name} marcada como cuenta de emergencia`
      : `Cuenta de ${name} desmarcada como cuenta de emergencia`,
  AccessRequested: () => "Más permisos solicitados",
  AccessDeclined: ({ name }) => `Petición de permisos de ${name} rechazada`,
  LookedAsRole: ({ name }) => `Páginas vistas con el rol ${name}`,
  PhonePinCompared: ({ isRight }) => (isRight ? "PIN telefónico correcto" : "PIN telefónico incorrecto"),
  PhoneCodeSent: () => "Código para una llamada enviado",
  PhoneCodeCompared: ({ isRight }) =>
    isRight ? "Código para una llamada correcto" : "Código para una llamada incorrecto",
  EntryLinksAllowed: ({ on }) =>
    on ? "Enlaces de inicio de sesión permitidos" : "Enlaces de inicio de sesión prohibidos",
  SignInServiceSwitched: ({ on, service }) =>
    on ? `Inicio de sesión con ${service} activado` : `Inicio de sesión con ${service} desactivado`,
  MailsSwitched: ({ on }) =>
    on ? "Envío de correos electrónicos reanudado" : "Envío de correos electrónicos detenido",
  MailReturned: ({ reason, recipient }) => `Correo electrónico a ${recipient} devuelto: ${reason}`,
  VisitorBlocked: ({ network }) =>
    `Inicio de sesión del personal desde ${network} bloqueado temporalmente: demasiados intentos fallidos`,
  ErrandBegun: ({ as, mayChange, minutes, reason }) => {
    const errand = `Cuenta abierta como ${as} durante ${format.minutes(minutes)}, ${mayChange ? "con cambios" : "solo lectura"}`;
    return reason === "" ? errand : `${errand}: ${reason}`;
  },
  TodoAdded: ({ todo }) => `Tarea “${todo}” añadida`,
  TodoEdited: ({ todo }) => `Tarea “${todo}” modificada`,
  TodoHanded: ({ from, to, todo }) => {
    if (to === null)
      return from === null ? `Tarea “${todo}” dejada sin asignar` : `Tarea “${todo}” retirada a ${from.name}`;
    return from === null
      ? `Tarea “${todo}” asignada a ${to.name}`
      : `Tarea “${todo}” reasignada de ${from.name} a ${to.name}`;
  },
  TodoDone: ({ todo }) => `Tarea “${todo}” marcada como terminada`,
  TodoReopened: ({ todo }) => `Tarea “${todo}” marcada como pendiente`,
  TodoStepHanded: ({ from, step, to, todo }) => {
    if (to === null) return `Paso “${step}” de la tarea “${todo}” dejado a quien haga el resto`;
    return from === null
      ? `Paso “${step}” de la tarea “${todo}” asignado a ${to.name}`
      : `Paso “${step}” de la tarea “${todo}” reasignado de ${from.name} a ${to.name}`;
  },
  TodoStepDone: ({ step, todo }) => `Paso “${step}” de la tarea “${todo}” marcado como terminado`,
  TodoStepReopened: ({ step, todo }) => `Paso “${step}” de la tarea “${todo}” marcado como pendiente`,
  TodoRemoved: ({ todo }) => `Tarea “${todo}” eliminada`,
  RecordSaved: ({ record, name }) => `Registro guardado: ${records[record]} “${name}”`,
  IssueTold: ({ name, status }) => `Incidente de red “${name}”: ${vocabulary.issueStatus[status]}`,
  PageAdded: ({ name }) => `Página “${name}” creada`,
  PagePublished: ({ name, number }) => `Versión ${number} de la página “${name}” publicada`,
  PageWithdrawn: ({ name }) => `Página “${name}” retirada`,
  VersionReleased: ({ name, number }) =>
    number === null ? `Nueva versión de “${name}” publicada` : `Versión ${number} de “${name}” publicada`,
  VersionWithdrawn: ({ name, number }) =>
    number === null ? `Versión de “${name}” retirada` : `Versión ${number} de “${name}” retirada`,
  VersionOffered: ({ name, number }) =>
    number === null ? `Versión de “${name}” ofrecida de nuevo` : `Versión ${number} de “${name}” ofrecida de nuevo`,
  IssueCompensated: ({ customers, name, share }) =>
    `Saldo del ${format.rate(share)} del precio mensual añadido por el incidente de red “${name}”, clientes: ${format.number(customers)}`,
  FollowingChanged: () => "Notificaciones sobre la red modificadas",
  NameWatched: ({ domain }) => `Seguimiento del dominio ${format.host(domain)} iniciado`,
  NameUnwatched: ({ domain }) => `Seguimiento del dominio ${format.host(domain)} finalizado`,
  WatchedNameFree: ({ domain }) => `Dominio en seguimiento ${format.host(domain)} disponible`,
  StockAwaited: ({ name, quantity }) => `Entrada en la lista de espera: ${format.number(quantity)}\u00a0× ${name}`,
  StockForgone: ({ name }) => `Salida de la lista de espera: ${name}`,
  StockKept: ({ name, quantity, until }) =>
    `Reservado para la lista de espera hasta el ${format.instant(until)}: ${format.number(quantity)}\u00a0× ${name}`,
  StockReleased: ({ name, quantity }) =>
    `Reserva para la lista de espera finalizada: ${format.number(quantity)}\u00a0× ${name}`,
  IssueFollowed: ({ name }) => `Suscripción al incidente de red “${name}” activada`,
  IssueUnfollowed: ({ name }) => `Suscripción al incidente de red “${name}” cancelada`,
  FollowerAdded: () => "Suscripción de visitante al estado de la red activada",
  FollowerRemoved: () => "Suscripción de visitante al estado de la red cancelada",
  ServerSilent: ({ checks, name }) => `Servidor “${name}” no disponible: ${asked(format, checks)}`,
  ServerAnswering: ({ checks, name }) => `Servidor “${name}” disponible de nuevo: ${asked(format, checks)}`,
  ServerEntered: ({ name }) => `Inicio de sesión en el panel del servidor “${name}”`,
  CertificateTrusted: ({ fingerprint, name }) =>
    `Certificado ${fingerprint} del servidor “${name}” marcado como de confianza`,
  RecordDeleted: ({ record, name }) => `Registro eliminado: ${records[record]} “${name}”`,
  TextReworded: ({ language, text }) => `Texto de una página modificado (${endonymOf(language)}): ${text}`,
  ArticleSaved: ({ name }) => `Artículo de ayuda “${name}” guardado`,
  ArticleWritten: ({ language, name }) => `Artículo de ayuda “${name}” redactado (${endonymOf(language)})`,
  ArticlePublished: ({ languages, name }) =>
    `Artículo de ayuda “${name}” publicado (${format.list(languages.map((language) => endonymOf(language)))})`,
  TranslationRemoved: ({ language, name }) =>
    `Traducción del artículo de ayuda “${name}” eliminada (${endonymOf(language)})`,
  RecordsArranged: ({ record }) => `Orden cambiado: ${records[record]}`,
  PromotionCodesMade: ({ prefix, count }) =>
    `${plural(format.count(count), { one: `${format.number(count)} código promocional creado`, many: `${format.number(count)} de códigos promocionales creados`, other: `${format.number(count)} códigos promocionales creados` })} con el prefijo ${prefix}`,
  ProductTried: ({ name, server }) => `Activación de ${name} probada en ${server}`,
  CostsChanged: ({ registrar, extensions }) =>
    `Precios de compra de ${plural(format.count(extensions), { one: `${format.number(extensions)} extensión`, many: `${format.number(extensions)} de extensiones`, other: `${format.number(extensions)} extensiones` })} cambiados en ${registrar}`,
  PricesAdopted: ({ extensions }) =>
    `Precios de ${plural(format.count(extensions), { one: `${format.number(extensions)} extensión`, many: `${format.number(extensions)} de extensiones`, other: `${format.number(extensions)} extensiones` })} fijados según los precios de compra`,
  ExtensionsChanged: ({ extensions }) =>
    plural(format.count(extensions), {
      one: `${format.number(extensions)} extensión de dominio modificada`,
      many: `${format.number(extensions)} de extensiones de dominio modificadas`,
      other: `${format.number(extensions)} extensiones de dominio modificadas`,
    }),
  UnionRulesAdded: ({ rules }) =>
    `${plural(format.count(rules), { one: `${format.number(rules)} regla de impuestos añadida`, many: `${format.number(rules)} de reglas de impuestos añadidas`, other: `${format.number(rules)} reglas de impuestos añadidas` })} para la Unión Europea`,
  ExchangeRatesTaken: ({ day, pricesFollowed }) =>
    pricesFollowed
      ? `Tipos de cambio publicados el ${format.day(day)} aplicados; precios ajustados`
      : `Tipos de cambio publicados el ${format.day(day)} aplicados`,
  TaxRateChanged: ({ before, country, rate }) =>
    `Tipo impositivo cambiado del ${format.rate(before)} al ${format.rate(rate)} (${format.country(country)})`,
  JobFailed: ({ task, subject }) => `Proceso fallido: ${vocabulary.task[task]}${subject === "" ? "" : ` (${subject})`}`,
  JobRetried: ({ task, subject }) => `Proceso fallido reintentado: ${vocabulary.task[task]} (${subject})`,
  WorkAssigned: ({ from, kind, subject, to }) => {
    const work = `${vocabulary.queueKind[kind]} (${subject})`;
    if (to === null)
      return from === null ? `Trabajo dejado sin asignar: ${work}` : `Trabajo retirado a ${from.name}: ${work}`;
    return from === null
      ? `Trabajo asignado a ${to.name}: ${work}`
      : `Trabajo reasignado de ${from.name} a ${to.name}: ${work}`;
  },
  WorkScheduled: ({ dueOn, kind, subject }) =>
    dueOn === null
      ? `Plazo del trabajo quitado: ${vocabulary.queueKind[kind]} (${subject})`
      : `Plazo del trabajo fijado para el ${format.day(dueOn)}: ${vocabulary.queueKind[kind]} (${subject})`,
  JobDismissed: ({ task, subject }) => `Proceso fallido descartado: ${vocabulary.task[task]} (${subject})`,
  TaskPostponed: ({ name, note, task, until }) => {
    const what = `${vocabulary.scheduledTask[task]}, ${name}${note === "" ? "" : ` – ${note}`}`;
    return until === null ? `Omitido una vez: ${what}` : `Aplazado hasta el ${format.day(until)}: ${what}`;
  },
  DailyWorkOrdered: ({ tasks }) =>
    tasks === null
      ? "Tareas diarias iniciadas manualmente"
      : `Parte de las tareas diarias iniciada manualmente: ${dailyTasks(format, tasks)}`,
  HookTested: ({ hook }) => `Prueba enviada mediante la notificación ${hook}`,
  ExportDownloaded: ({ name }) => `Exportación “${name}” descargada`,
  ReportDownloaded: ({ report }) => `Informe “${report}” descargado`,
  ListExported: ({ kind }) => `Lista exportada: ${vocabulary.takenList[kind]}`,
  ReportsSent: ({ reports }) => `Informes enviados: ${reports}`,
  BooksHandedOver: ({ entries, month }) =>
    `Contabilidad de ${format.month(month)} entregada: ${plural(format.count(entries), { one: `${format.number(entries)} asiento`, many: `${format.number(entries)} de asientos`, other: `${format.number(entries)} asientos` })}`,
  BooksTakenBack: ({ month }) => `Entrega de la contabilidad de ${format.month(month)} deshecha`,
  TaxReturnFiled: ({ name, span }) => `Declaración marcada como presentada: ${name}, ${format.span(span)}`,
  TaxFilingTakenBack: ({ name, span }) => `Declaración marcada como no presentada: ${name}, ${format.span(span)}`,
  DailyWorkDone: ({ failures, tasks }) => {
    const failed = plural(format.count(failures), {
      one: `${format.number(failures)} error`,
      many: `${format.number(failures)} de errores`,
      other: `${format.number(failures)} errores`,
    });
    if (tasks === null) return failures === 0 ? "Tareas diarias terminadas" : `Tareas diarias terminadas con ${failed}`;
    return failures === 0
      ? `Parte de las tareas diarias terminada: ${dailyTasks(format, tasks)}`
      : `Parte de las tareas diarias terminada con ${failed}: ${dailyTasks(format, tasks)}`;
  },
  HostedLooksOrdered: ({ names }) =>
    `Nueva comprobación de ${plural(format.count(names), { one: `${format.number(names)} nombre de dominio`, many: `${format.number(names)} de nombres de dominio`, other: `${format.number(names)} nombres de dominio` })} solicitada`,
  DomainSyncsOrdered: ({ domains }) =>
    `Sincronización de ${plural(format.count(domains), { one: `${format.number(domains)} dominio`, many: `${format.number(domains)} de dominios`, other: `${format.number(domains)} dominios` })} con los registradores solicitada`,
  FileHomeChanged: ({ fileKind, store }) =>
    `Almacén de archivos cambiado: ${vocabulary.fileKind[fileKind]} → ${store ?? "este servidor"}`,
  FilesMoved: ({ fileKind, files }) =>
    `${plural(format.count(files), { one: `${format.number(files)} archivo trasladado`, many: `${format.number(files)} de archivos trasladados`, other: `${format.number(files)} archivos trasladados` })}: ${vocabulary.fileKind[fileKind]}`,
  SecretsResealed: ({ secrets }) =>
    `${plural(format.count(secrets), { one: `${format.number(secrets)} secreto guardado cifrado`, many: `${format.number(secrets)} de secretos guardados cifrados`, other: `${format.number(secrets)} secretos guardados cifrados` })} con la clave nueva`,
  FileHeld: ({ name, scan }) =>
    scan._tag === "TooLarge"
      ? `Archivo ${name} bloqueado por el análisis antivirus por ser demasiado grande para analizarlo`
      : scan.what === null
        ? `Archivo ${name} bloqueado por el análisis antivirus`
        : `Archivo ${name} bloqueado por el análisis antivirus: ${scan.what}`,
  FileReleased: ({ name }) => `Archivo ${name} desbloqueado`,
  BackupsPlanned: ({ isSealed, keepDays, where }) => {
    const kept = plural(format.count(keepDays), {
      one: `${format.number(keepDays)} día`,
      many: `${format.number(keepDays)} de días`,
      other: `${format.number(keepDays)} días`,
    });
    return isSealed
      ? `Copias de seguridad cifradas en ${where}, conservadas durante ${kept}`
      : `Copias de seguridad en ${where} sin cifrar, conservadas durante ${kept}`;
  },
  BackupsStopped: () => "Copias de seguridad desactivadas",
  BackupsSealed: ({ recipient }) => `Copias de seguridad cifradas para la clave pública ${recipient}`,
  BackupSealProven: ({ recipient }) => `Clave privada de ${recipient} confirmada`,
  BackupsUnsealed: () => "Cifrado de las copias de seguridad desactivado",
  BackupKeyMade: () => "Nueva clave para el servidor de copias de seguridad creada",
  BackupMade: ({ name, size }) => `Copia de seguridad ${name} creada (${format.fileSize(size)})`,
  BackupTaken: ({ name }) => `Copia de seguridad ${name} descargada`,
  ImportDone: ({ added, source }) =>
    `${plural(format.count(added), { one: `${format.number(added)} registro importado`, many: `${format.number(added)} de registros importados`, other: `${format.number(added)} registros importados` })} de ${source}`,
  WorkResumed: ({ madeAt }) => `Trabajo reanudado tras restaurar la copia de seguridad del ${format.instant(madeAt)}`,
  EventReported: ({ address, name, text }) =>
    `${name}${text === "" ? "" : `: ${text}`}${address === null ? "" : ` (${address})`}`,
  VersionChanged: ({ backup, from, to }) =>
    from === null
      ? `Plugins de wsctl ${to} actualizados; copia de seguridad previa: ${backup}`
      : `wsctl actualizado de ${from} a ${to}; copia de seguridad previa: ${backup}`,
  NoteAdded: ({ sticky }) => (sticky ? "Nota fijada añadida" : "Nota añadida"),
  NoteEdited: ({ sticky }) => (sticky ? "Nota fijada modificada" : "Nota modificada"),
  NoteRemoved: () => "Nota eliminada",
  AccountFileAdded: ({ shared, title }) =>
    shared ? `Archivo “${title}” compartido con el cliente` : `Archivo “${title}” añadido`,
  AccountFileChanged: ({ shared, title }) =>
    shared
      ? `Archivo “${title}” modificado, visible para el cliente`
      : `Archivo “${title}” modificado, visible solo para el personal`,
  AccountFileRemoved: ({ title }) => `Archivo “${title}” eliminado`,
  TicketFeeProposed: ({ amount, description, ticket }) =>
    `Trabajo facturable “${description}” (${format.money(amount)}) propuesto en la solicitud ${ticket}`,
  TicketFeeAccepted: ({ amount, description, ticket }) =>
    `Trabajo facturable “${description}” (${format.money(amount)}) aceptado en la solicitud ${ticket}`,
  TicketFeeDeclined: ({ amount, description, ticket }) =>
    `Trabajo facturable “${description}” (${format.money(amount)}) rechazado en la solicitud ${ticket}`,
  TicketFeeWithdrawn: ({ amount, description, ticket }) =>
    `Trabajo facturable “${description}” (${format.money(amount)}) retirado en la solicitud ${ticket}`,
  ProjectAgreed: ({ amount, project }) => `Precio de ${format.money(amount)} acordado para el proyecto “${project}”`,
  ProjectPriceBilled: ({ amount, project }) => `Proyecto “${project}” facturado por ${format.money(amount)}`,
  TicketBilled: ({ amount, description, ticket }) =>
    `Importe de ${format.money(amount)} facturado por “${description}” en la solicitud ${ticket}`,
  TicketOrdered: ({ order, ticket }) => `Pedido ${order} realizado desde la solicitud ${ticket}`,
});

export const serverFields: Messages["serverFields"] = {
  firstPrefix: "Prefijo del primer servidor de nombres",
  secondPrefix: "Prefijo del segundo servidor de nombres",
  prefixHint: "Solo para servidores de nombres alojados en este servidor: ns1 → ns1.example.com",
};

export const installation: Messages["installation"] = {
  full: "Acceso completo",
  support: "Soporte",
  billing: "Facturación",
  onHold: "En espera",
  inProgress: "En curso",
  notSetUp: "wsctl aún no está configurado; el enlace para configurarlo está en el registro del servidor",
};

export const event: Messages["event"] = {
  customer: "Cliente",
  subject: "Asunto",
  department: "Departamento",
  assignee: "Responsable",
  products: (count) => plural(count, { one: "Producto", many: "Productos", other: "Productos" }),
  domain: "Dominio",
  total: "Total",
  status: "Estado",
  open: "Abrir en wsctl",
};

export const objection: Messages["objection"] = {
  fact: (name, value) => `${name}: ${value}`,
  subject: (number) => `Corrección de la factura ${number}`,
  kind: "Tipo",
  expected: "Importe esperado",
};

export const handWork: Messages["handWork"] = {
  note: "Sin panel; nada ha cambiado en ningún servidor",
};
