import { Array } from "effect";

import type { KeyReplaced, TicketChange } from "#domain/Activity";
import type { DailyTask } from "#domain/DailyWork";
import { endonymOf } from "#domain/Language";
import type { SignUp } from "#domain/Sessions";
import type { ContactPermission, ServerCheck, SignInNotice, SignInWay } from "#domain/Vocabulary";
import { outlineOf } from "#domain/Zone";

import { sidesOf } from "../../Cells.ts";
import { firstWay } from "../../FirstWays.ts";
import type { Format } from "../../Format.ts";
import { listed } from "../../Listed.ts";
import type { Messages } from "../../Messages.ts";
import { type Count, pluralOf } from "../../Plural.ts";
import { vocabulary } from "./vocabulary.ts";

const plural = pluralOf("fr");
const years = (n: Count) => plural(n, { one: `${n.text} an`, many: `${n.text} d’années`, other: `${n.text} ans` });

export const device: Messages["device"] = ({ browser, system }) =>
  browser === null || system === null ? (browser ?? system ?? "Appareil inconnu") : `${browser} sous ${system}`;

export const byProgram: Messages["byProgram"] = (name, key) => `${name}, clé d’API « ${key} »`;

export const invoice: Messages["invoice"] = {
  payment: (number, company, count) =>
    plural(count, {
      one: `Facture ${number} – ${company}`,
      many: `Factures ${number} – ${company}`,
      other: `Factures ${number} – ${company}`,
    }),
  keeping: (company) => `Moyen de paiement pour ${company}`,
  onward: "Continuer vers le prestataire de paiement",
  named: (name, domain) => `${name} – ${domain}`,
  during: (what, period) => `${what} (${period})`,
  worked: (what, hours, rate) => `${what} (${hours} h à ${rate})`,
  done: (day, what) => `${day} : ${what}`,
  projectTask: (project, task) => `${project} : ${task}`,
  option: (name, choice) => `${name} : ${choice}`,
  setupFee: (name) => `${name} – frais d’installation`,
  unused: (name) => `${name}, jours non utilisés`,
  promotion: (code, name) => `Promotion ${code} – ${name}`,
  bundle: (bundle, name) => `${bundle} – ${name}`,
  adjustment: (reason, name) => `${reason} – ${name}`,
  registration: (domain, n) => `Enregistrement de ${domain} pour ${years(n)}`,
  transfer: (domain, n) => `Transfert de ${domain}, prolongé de ${years(n)}`,
  renewal: (domain, n) => `Renouvellement de ${domain} pour ${years(n)}`,
  includedWith: (name) => `Inclus dans ${name}`,
  forYears: {
    register: (n) => `Enregistrement, ${years(n)}`,
    transfer: (n) => `Transfert, prolongé de ${years(n)}`,
  },
  change: (from, to) => `Passage de ${from} à ${to}`,
  changedOptions: (name) => `Changement des options de ${name}`,
  priceThen: (price) => `Prix ensuite : ${price}`,
  serviceGoesOn: (name) => `Renouvellement : ${name}`,
  domainGoesOn: "Renouvellement",
  usage: (metric, what) => `${metric} : ${what}`,
  used: {
    average: (used, included) => `Moyenne des jours : ${used}${included === null ? "" : `, inclus : ${included}`}`,
    sum: (used, included) => `Consommé : ${used}${included === null ? "" : `, inclus : ${included}`}`,
  },
  charged: (quantity, price, part, amount) =>
    `${quantity} × ${price}${part === null ? "" : ` × ${part} du mois`} = ${amount}`,
  quote: (number, subject) => `Devis ${number} : ${subject}`,
  deposit: (share, what) => `Acompte (${share}) : ${what}`,
  rest: (share, what) => `Solde (${share}) : ${what}`,
  lateFee: "Frais de retard de paiement",
  late: {
    grace: (domain) => `Frais pour le renouvellement tardif de ${domain}`,
    redemption: (domain) => `Frais pour la récupération de ${domain}`,
  },
  funds: "Crédit du compte",
  refunded: "Paiement remboursé",
  withdrawn: "Facture annulée",
  replaced: "Remplacée par une autre facture",
  taxIdConfirmed: "Numéro de TVA confirmé, autoliquidation",
  paidLate: "Retard de paiement",
  neverPaid: "Non payée",
  waived: "Solde abandonné",
  serviceEnds: "Service non poursuivi",
  handedOver: "Transféré à un autre client",
  paused: "Non facturé pendant une suspension",
  notRenewed: "Nom de domaine non renouvelé",
  extraEnds: "Option supplémentaire du domaine arrêtée",
  changeWithdrawn: "Modification retirée",
  orderWithdrawn: "Commande annulée",
  contractWithdrawn: "Rétractation du contrat",
};

export const suspension: Messages["suspension"] = {
  Overdue: () => "Paiement en retard",
  WithParent: () => "Service principal suspendu",
  Limit: () => "Limite de consommation du mois atteinte",
  Staff: ({ note }) => (note === "" ? "Décision de l’équipe" : note),
};

export const credit: Messages["credit"] = () => ({
  Applied: ({ invoice: number }) => `Utilisé pour la facture ${number}`,
  Overpaid: ({ invoice: number }) => `Trop-perçu sur la facture ${number}`,
  FundsAdded: ({ invoice: number }) => `Acheté avec la facture ${number}`,
  Received: ({ payment }) => `Paiement ${payment}`,
  PaidOut: ({ payment }) => `Versement ${payment}`,
  InvoiceCancelled: ({ invoice: number }) => `Restitué par la facture annulée ${number}`,
  InvoiceReduced: ({ invoice: number }) => `Restitué par la facture réduite ${number}`,
  PaymentCredited: ({ payment }) => `Remboursement du paiement ${payment}`,
  OrderWithdrawn: ({ order }) => `Paiement de la commande annulée ${order}`,
  RefundTaken: ({ refund }) => `Reversé avec le remboursement ${refund}`,
  PaymentStruck: ({ payment }) => `Paiement ${payment} retiré des comptes`,
  WrittenOff: ({ refund }) => `Passé en perte : le remboursement ${refund} comprenait un crédit déjà dépensé`,
  Commission: () => "Commission d’affiliation",
  PayoutRequested: () => "Retrait demandé vers un compte bancaire",
  PayoutReturned: () => "Retrait non effectué",
  Imported: () => "Repris de l’ancien système",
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
  Array.isReadonlyArrayNonEmpty(changes)
    ? `${deed} : ${Array.join(
        Array.map(changes, (change) => `${nameOf(change)}${wasAndIs(said, change)}`),
        " ; ",
      )}`
    : deed;

export const records: Messages["records"] = {
  admin: "compte d’administration",
  affiliate: "compte d’affiliation",
  announcement: "annonce",
  apiKey: "clé d’API",
  accountKey: "clé d’API du compte",
  article: "article",
  block: "règle de blocage",
  trustedNetwork: "réseau autorisé",
  ipRange: "plage d’adresses IP",
  identity_provider: "service de connexion",
  botProtection: "protection contre les robots",
  application: "application",
  accessPoint: "point d’accès Peppol",
  rateSource: "source de taux de change",
  relay: "service d’envoi d’e-mails",
  assessor: "service antifraude",
  captcha: "service de captcha",
  secondStep: "service de deuxième étape",
  bookkeeper: "logiciel de comptabilité",
  connector: "connecteur",
  decider: "jeu de règles",
  taxService: "service de calcul des taxes",
  invoiceSystem: "système national de facturation",
  mailingList: "logiciel de newsletters",
  exporter: "format de fichiers comptables",
  certificateSupplier: "fournisseur de certificats",
  authority: "administration fiscale",
  staffNote: "note",
  calendarEvent: "événement",
  campaign: "campagne",
  conditionSet: "conditions enregistrées",
  cannedReply: "réponse type",
  category: "catégorie",
  contact: "contact",
  currency: "devise",
  customer: "client",
  customerGroup: "groupe de clients",
  ownPage: "page",
  department: "département",
  dispatch: "envoi régulier",
  deliveryServer: "serveur SFTP pour les rapports",
  domain: "domaine",
  followUp: "message de suivi",
  extensionCategory: "catégorie d’extensions",
  field: "champ personnalisé",
  download: "fichier à télécharger",
  export: "export",
  gateway: "prestataire de paiement",
  hook: "notification",
  mailAccount: "compte de messagerie",
  mailFilter: "filtre d’e-mails",
  networkIssue: "incident réseau",
  optionGroup: "groupe d’options",
  order: "commande",
  plugin: "extension",
  picture: "image",
  product: "produit",
  productGroup: "groupe de produits",
  projectStatus: "statut de projet",
  promotion: "promotion",
  quote: "devis",
  registrar: "bureau d’enregistrement",
  role: "rôle",
  savedView: "vue",
  server: "serveur",
  serverGroup: "groupe de serveurs",
  service: "service",
  store: "espace de stockage",
  settings: "paramètres",
  taskList: "liste de tâches",
  taxRule: "règle de taxe",
  taxClass: "classe de taxe",
  taxReturn: "déclaration de taxes",
  template: "modèle d’e-mail",
  ticketRule: "règle pour les demandes",
  ticketStatus: "statut de demande",
  tld: "extension de domaine",
  trackingLink: "lien de suivi",
  formerAddress: "ancien lien",
  bundle: "offre groupée",
  user: "personne",
};

const dailyTasks = ({ list }: Format, tasks: ReadonlyArray<DailyTask>): string =>
  list(Array.map(tasks, (task) => vocabulary.dailyTask[task]));

/** Where a server is asked whether it works. */
const asked = ({ list }: Format, checks: ReadonlyArray<ServerCheck>): string =>
  list(Array.map(checks, (check) => vocabulary.serverPart[check]));

/** With what somebody signed in, if that is known. */
const signedInWith = ({ list }: Format, ways: ReadonlyArray<SignInWay>): string =>
  Array.isReadonlyArrayEmpty(ways) ? "" : ` (${list(Array.map(ways, (way) => vocabulary.signInWay[way]))})`;

/** With what somebody signed up, and which website had led them here. */
const signedUpWith = ({ host }: Format, { from, way }: SignUp): string => {
  const name = firstWay(way, vocabulary.signInWay);
  return from === null ? name : `${name}, via ${host(from)}`;
};

/** What somebody has mails about that concerns how they sign in. */
const noticed = ({ list }: Format, notices: ReadonlyArray<SignInNotice>): string =>
  Array.isReadonlyArrayEmpty(notices) ? "aucun" : list(Array.map(notices, (notice) => vocabulary.signInNotice[notice]));

const allowed = (format: Format, permissions: ReadonlyArray<ContactPermission>) =>
  format.list(Array.map(permissions, (each) => vocabulary.contactPermission[each]));

/** The same for the key of an administrator and that of an account. */
const keyReplaced = ({ day }: Format, what: string, { name, until }: KeyReplaced): string =>
  `Remplacement de la ${what} ${name} ; l’ancienne reste valable jusqu’au ${day(until)}`;

export const activity: Messages["activity"] = (format, inWords) => ({
  DraftCreated: ({ total }) => `Création d’un brouillon de facture de ${format.money(total)}`,
  DraftDeleted: ({ total }) => `Suppression d’un brouillon de facture de ${format.money(total)}`,
  DraftEdited: () => "Modification d’un brouillon de facture",
  DraftCancelled: () => "Annulation d’un brouillon de facture",
  InvoiceCreated: ({ invoice: number, total }) => `Création de la facture ${number} de ${format.money(total)}`,
  InvoiceIssued: ({ invoice: number }) => `Émission de la facture ${number}`,
  InvoiceOpened: ({ invoice: number }) => `Ouverture de la facture ${number}`,
  InvoiceEdited: ({ invoice: number }) => `Modification de la facture ${number}`,
  InvoiceReduced: ({ invoice: number }) => `Retrait de lignes de la facture ${number}`,
  InvoiceCancelled: ({ invoice: number }) => `Annulation de la facture ${number}`,
  InvoicePaid: ({ invoice: number }) => `Facture ${number} payée`,
  LateFeeAdded: ({ invoice: number, fee }) => `Ajout de frais de retard de ${format.money(fee)} à la facture ${number}`,
  InvoiceDeferred: ({ invoice: number, due }) => `Report de l’échéance de la facture ${number} au ${format.day(due)}`,
  InvoiceResent: ({ invoice: number }) => `Nouvel envoi de la facture ${number}`,
  InvoiceWayChosen: ({ invoice: number, gateway }) =>
    gateway === ""
      ? `Prestataire de paiement de la facture ${number} retiré`
      : `Prestataire de paiement de la facture ${number} défini : ${gateway}`,
  GatewayReplaced: ({ former, gateway }) =>
    gateway === ""
      ? `Prestataire de paiement ${former} abandonné, sans remplaçant`
      : `Prestataire de paiement ${former} remplacé par ${gateway}`,
  InvoiceReplaced: ({ invoice: number, by }) => `Remplacement de la facture ${number} par ${by}`,
  InvoiceHeld: ({ invoice: number, hold }) => `Mise en attente de la facture ${number} : ${vocabulary.hold[hold]}`,
  ChargeOrdered: ({ invoice: number }) => `Prélèvement de la facture ${number} lancé`,
  SuspensionOrdered: ({ invoice: number }) => `Suspension des services de la facture ${number} lancée`,
  InvoiceReleased: ({ invoice: number }) => `Fin de la mise en attente de la facture ${number}`,
  InvoiceReopened: ({ invoice: number }) => `Facture ${number} de nouveau à payer`,
  CreditNoteIssued: ({ invoice: number, note, total }) =>
    `Émission de l’avoir ${note} de ${format.money(total)} sur la facture ${number}`,
  DebitNoteIssued: ({ invoice: number, note, total }) =>
    `Émission de la note de débit ${note} de ${format.money(total)} sur la facture ${number}`,
  PaymentStruck: ({ invoice: number, amount, reference }) =>
    `Retrait des comptes du paiement ${reference} de ${format.money(amount)} de la facture ${number}`,
  NumberAdvanced: ({ document, number }) => `Prochain numéro défini : ${vocabulary.documentKind[document]} ${number}`,
  PaymentReceived: ({ invoice: number, amount, gateway, reference }) =>
    `Réception de ${format.money(amount)} pour la facture ${number} (${gateway}, ${reference})`,
  CreditUsed: ({ invoice: number, amount }) => `${format.money(amount)} de la facture ${number} payés avec le crédit`,
  PaymentRefunded: ({ invoice: number, amount, reference }) =>
    `Remboursement de ${format.money(amount)} du paiement ${reference} de la facture ${number}`,
  PaymentCredited: ({ invoice: number, amount, reference }) =>
    `Conversion en crédit de ${format.money(amount)} du paiement ${reference} de la facture ${number}`,
  PaymentBegun: ({ invoice: number, gateway, amount }) =>
    `Début du paiement de ${format.money(amount)} pour la facture ${number} (${gateway})`,
  PaymentFailed: ({ invoice: number, gateway, reason }) =>
    `Échec du paiement de la facture ${number} (${gateway}) : ${reason}`,
  ChargeFailed: ({ invoice: number, gateway, method, amount, reason }) =>
    `Échec du prélèvement de ${format.money(amount)} pour la facture ${number} (${gateway}${method === "" ? "" : `, ${method}`}) : ${reason}`,
  RefundFailed: ({ gateway, payment, refund, reason }) =>
    `Échec du remboursement ${refund} du paiement ${payment} (${gateway}) : ${reason}`,
  MoneyReceived: ({ amount, gateway, reference }) =>
    `${format.money(amount)} reçus sans facture (${gateway}, ${reference})`,
  MoneyPaidOut: ({ amount, gateway, reference }) =>
    `${format.money(amount)} versés au client (${gateway}, ${reference})`,
  MoneyReturned: ({ amount, reference }) => `${format.money(amount)} du paiement ${reference} sans facture remboursés`,
  MoneyStruck: ({ amount, reference }) => `${format.money(amount)} de la transaction ${reference} retirés des comptes`,
  TransactionEdited: ({ reference }) => `Transaction ${reference} modifiée`,
  BankStatementRead: ({ account, count }) =>
    plural(format.count(count), {
      one: `Relevé bancaire de ${account} importé : ${format.number(count)} nouvel encaissement`,
      many: `Relevé bancaire de ${account} importé : ${format.number(count)} de nouveaux encaissements`,
      other: `Relevé bancaire de ${account} importé : ${format.number(count)} nouveaux encaissements`,
    }),
  BankEntriesIgnored: ({ count }) =>
    plural(format.count(count), {
      one: `${format.number(count)} encaissement bancaire ignoré`,
      many: `${format.number(count)} d’encaissements bancaires ignorés`,
      other: `${format.number(count)} encaissements bancaires ignorés`,
    }),
  BankEntriesReopened: ({ count }) =>
    plural(format.count(count), {
      one: `${format.number(count)} encaissement bancaire rouvert`,
      many: `${format.number(count)} d’encaissements bancaires rouverts`,
      other: `${format.number(count)} encaissements bancaires rouverts`,
    }),
  DebitFileMade: ({ amount, count, name }) =>
    plural(format.count(count), {
      one: `Fichier de prélèvements ${name} créé : ${format.number(count)} prélèvement, ${format.money(amount)}`,
      many: `Fichier de prélèvements ${name} créé : ${format.number(count)} de prélèvements, ${format.money(amount)}`,
      other: `Fichier de prélèvements ${name} créé : ${format.number(count)} prélèvements, ${format.money(amount)}`,
    }),
  DebitFileHandedIn: ({ name }) => `Fichier de prélèvements ${name} remis à la banque`,
  DebitFileWithdrawn: ({ name }) => `Fichier de prélèvements ${name} abandonné`,
  InvoicesGathered: ({ amount, invoices }) =>
    `${format.list(invoices)} réunies pour un seul paiement de ${format.money(amount)}`,
  PaymentLinkMade: ({ amount, invoices, recipient, until }) =>
    recipient === null
      ? `Lien de paiement créé pour ${format.list(invoices)} : ${format.money(amount)}, valable jusqu’au ${format.day(until)}`
      : `Lien de paiement pour ${format.list(invoices)} envoyé à ${recipient} : ${format.money(amount)}, valable jusqu’au ${format.day(until)}`,
  PaymentLinkWithdrawn: ({ invoices, recipient }) =>
    recipient === null
      ? `Lien de paiement pour ${format.list(invoices)} annulé`
      : `Lien de paiement pour ${format.list(invoices)} envoyé à ${recipient} annulé`,
  MethodLinkSent: ({ recipient, until }) =>
    `Lien pour un moyen de paiement envoyé à ${recipient}, valable jusqu’au ${format.day(until)}`,
  MethodLinkWithdrawn: ({ recipient }) => `Lien pour un moyen de paiement envoyé à ${recipient} annulé`,
  PaymentReminded: ({ amount, invoices }) =>
    `Rappel envoyé pour ${format.list(invoices)} : ${format.money(amount)} à payer`,
  PaymentMissing: ({ invoice: number }) => `Paiement attendu pour la facture ${number} non reçu à temps`,
  CreditAdjusted: ({ amount, note }) => `Ajustement du crédit de ${format.money(amount)} : ${note}`,
  StatementSent: ({ span }) => `Envoi du relevé de compte pour ${format.span(span)}`,
  StatementSendingChosen: ({ every }) =>
    every === null
      ? "Fin de l’envoi régulier des relevés de compte"
      : every === "monthly"
        ? "Envoi d’un relevé de compte chaque mois"
        : "Envoi d’un relevé de compte chaque trimestre",
  CustomerDataExported: ({ parts }) =>
    `Export des données du compte : ${format.list(Array.map(parts, (part) => vocabulary.dataPart[part]))}`,
  CustomerDataSent: ({ parts, until }) =>
    `Copie des données mise à disposition jusqu’au ${format.day(until)} : ${format.list(Array.map(parts, (part) => vocabulary.dataPart[part]))}`,
  PayMethodKept: ({ label }) => `Enregistrement du moyen de paiement ${label}`,
  PayMethodsArranged: ({ methods }) => `Les moyens de paiement sont débités dans cet ordre : ${format.list(methods)}`,
  ChargingChosen: () => "Modification du prélèvement automatique des factures",
  PayMethodRemoved: ({ label }) => `Suppression du moyen de paiement ${label}`,
  PayMethodChanged: ({ label }) => `Modification du moyen de paiement ${label}`,
  PayMethodLapsed: ({ label }) => `Suppression du moyen de paiement ${label} : prélèvement impossible`,
  DisputeOpened: ({ reference, payment, amount }) =>
    `Ouverture d’un litige par le client sur ${format.money(amount)} du paiement ${payment} (${reference})`,
  DisputeChanged: ({ reference, state }) => `Litige ${reference} : ${vocabulary.disputeState[state]}`,
  DeliveryChanged: ({ correction, invoice: number, state }) =>
    correction === null
      ? `Facture ${number} par Peppol : ${vocabulary.deliveryState[state]}`
      : `${vocabulary.documentKind[correction.kind]} ${correction.number} sur la facture ${number} par Peppol : ${vocabulary.deliveryState[state]}`,
  DocumentSubmitted: ({ correction, invoice: number, program }) =>
    correction === null
      ? `Facture ${number} enregistrée dans ${program}`
      : `${vocabulary.documentKind[correction.kind]} ${correction.number} sur la facture ${number} : enregistrement dans ${program}`,
  PaymentSubmitted: ({ amount, invoice: number, program, reference }) =>
    `Paiement ${reference} de la facture ${number} enregistré dans ${program} : ${format.money(amount)}`,
  DocumentCleared: ({ correction, invoice: number, state, system }) =>
    correction === null
      ? `Facture ${number} auprès de ${system} : ${vocabulary.clearanceState[state]}`
      : `${vocabulary.documentKind[correction.kind]} ${correction.number} sur la facture ${number} auprès de ${system} : ${vocabulary.clearanceState[state]}`,
  SupplierInvoiceReceived: ({ kind, number, source, supplier, total }) =>
    `Reçu de ${supplier} par ${source} : ${vocabulary.documentKind[kind]} ${number}, ${format.money(total)}`,
  SupplierInvoiceForwarded: ({ kind, number, supplier, to }) =>
    `Transféré à ${to} : ${vocabulary.documentKind[kind]} ${number} de ${supplier}`,
  EarlierDocumentsSubmitted: ({ count, program, since }) =>
    plural(format.count(count), {
      one: `${format.number(count)} document émis depuis le ${format.day(since)} transmis à ${program}`,
      many: `${format.number(count)} de documents émis depuis le ${format.day(since)} transmis à ${program}`,
      other: `${format.number(count)} documents émis depuis le ${format.day(since)} transmis à ${program}`,
    }),
  DisputeAnswered: ({ reference, isSubmitted }) =>
    isSubmitted ? `Envoi des preuves pour le litige ${reference}` : `Rédaction des preuves pour le litige ${reference}`,
  DisputeAccepted: ({ reference }) => `Abandon du litige ${reference}`,
  OrderPlaced: ({ order }) => `Commande ${order} passée`,
  OrderAccepted: ({ order }) => `Commande ${order} acceptée`,
  OrderAssessed: ({ order, score, isHeld }) =>
    isHeld
      ? `Commande ${order} contrôlée contre la fraude : ${format.number(score)} sur 100, en attente de l’équipe`
      : `Commande ${order} contrôlée contre la fraude : ${format.number(score)} sur 100, rien de suspect`,
  OrderHeld: ({ order }) => `Commande ${order} en attente de l’équipe selon les règles sur les commandes suspectes`,
  OrderCancelled: ({ cause, order }) =>
    cause === undefined
      ? `Commande ${order} annulée`
      : `Commande ${order} annulée : ${vocabulary.refusalReason[cause]}`,
  OrderMarkedFraud: ({ order }) => `Commande ${order} signalée comme frauduleuse`,
  OrderReopened: ({ order }) => `Commande ${order} remise en attente`,
  OrderNoted: ({ order }) => `Remarques de la commande ${order} modifiées`,
  OrderLabelled: ({ order, label }) =>
    label === null
      ? `Étiquette de la commande ${order} retirée`
      : `Étiquette « ${label} » attribuée à la commande ${order}`,
  OrderLabelsSaved: ({ labels }) =>
    Array.isReadonlyArrayEmpty(labels)
      ? "Suppression de toutes les étiquettes de commande"
      : `Modification des étiquettes de commande : ${format.list(labels)}`,
  OrderReferred: ({ order, affiliate }) => `Commande ${order} attribuée à l’affilié ${affiliate}`,
  OrderNotReferred: ({ order }) => `Affilié retiré de la commande ${order}`,
  OrderCredited: ({ invoice: number, order, amount }) =>
    `Conversion en crédit de ${format.money(amount)} de la facture ${number} : commande ${order} annulée`,
  OrderBegun: ({ order }) => `Commande ${order} commencée après le délai de rétractation`,
  BeginningAsked: ({ order }) => `Début de la commande ${order} demandé avant la fin du délai de rétractation`,
  ContractWithdrawn: ({ amount, order }) =>
    `Rétractation du contrat de la commande ${order} ; ${format.money(amount)} à rembourser`,
  ServiceEdited: ({ changes, service }) =>
    different(inWords, `Modification du service ${service}`, ({ field }) => vocabulary.serviceField[field], changes),
  ServicePasswordShown: ({ service }) => `Consultation du mot de passe du service ${service}`,
  ConsoleOpened: ({ service }) => `Ouverture de la console de ${service}`,
  DeedDone: ({ deed, service }) => `${inWords(deed)} : ${service}`,
  PluginDeedDone: ({ deed, page }) => `Action « ${inWords(deed)} » exécutée sous « ${inWords(page)} »`,
  ServiceFieldPasswordShown: ({ field, service }) =>
    `Consultation du mot de passe sous « ${field} » du service ${service}`,
  MailboxMade: ({ service, address }) => `Création de la boîte e-mail ${address} du service ${service}`,
  MailboxChanged: ({ service, address }) => `Modification de la boîte e-mail ${address} du service ${service}`,
  MailboxRemoved: ({ service, address }) => `Suppression de la boîte e-mail ${address} du service ${service}`,
  SiteForwardsChanged: ({ service }) => `Modification des redirections d’e-mails du service ${service}`,
  CertificateOrdered: ({ names, service }) => `Demande d’un certificat pour ${format.list(names)} : ${service}`,
  CertificateIssued: ({ names, service }) => `Certificat émis pour ${format.list(names)} : ${service}`,
  CertificateInstalled: ({ names, service }) => `Installation du certificat pour ${format.list(names)} : ${service}`,
  CertificateRefused: ({ names, service }) => `Certificat non émis pour ${format.list(names)} : ${service}`,
  CertificateGivenUp: ({ names, service }) => `Abandon du certificat pour ${format.list(names)} : ${service}`,
  CertificateKeyShown: ({ names, service }) =>
    `Consultation de la clé du certificat pour ${format.list(names)} : ${service}`,
  SiteBackupOrdered: ({ service }) => `Demande de sauvegarde du service ${service}`,
  SiteBackupFailed: ({ service }) => `Échec de la sauvegarde du service ${service}`,
  SiteRestoreOrdered: ({ madeAt, service }) =>
    `Demande de restauration du service ${service} à partir de la sauvegarde du ${format.moment(madeAt)}`,
  SiteThingMade: ({ name, service, tool }) =>
    `Création pour le service ${service} : ${vocabulary.siteTool[tool]} ${name}`,
  SiteThingChanged: ({ name, service, tool }) =>
    `Modification pour le service ${service} : ${vocabulary.siteTool[tool]} ${name}`,
  SiteThingRemoved: ({ name, service, tool }) =>
    `Suppression pour le service ${service} : ${vocabulary.siteTool[tool]} ${name}`,
  SiteThingEntered: ({ name, service, tool }) =>
    `Connexion pour le service ${service} : ${vocabulary.siteTool[tool]} ${name}`,
  SshKeyAdded: ({ fingerprint, name, service }) => `Ajout de la clé SSH ${name} (${fingerprint}) au service ${service}`,
  SshKeyRemoved: ({ fingerprint, name, service }) =>
    `Suppression de la clé SSH ${name} (${fingerprint}) du service ${service}`,
  SiteBackupDownloaded: ({ file, service }) => `Téléchargement de ${file} du service ${service}`,
  SiteBackupRemoved: ({ madeAt, service }) =>
    `Suppression de la sauvegarde du ${format.moment(madeAt)} du service ${service}`,
  SiteRestored: ({ madeAt, service }) =>
    `Restauration du service ${service} à partir de la sauvegarde du ${format.moment(madeAt)}`,
  SiteRestoreFailed: ({ madeAt, service }) =>
    `Échec de la restauration du service ${service} à partir de la sauvegarde du ${format.moment(madeAt)}`,
  RelocationOrdered: ({ from, service, startsAt, to }) =>
    `Déplacement du service ${service} de ${from} vers ${to} prévu le ${format.instant(startsAt)}`,
  ServiceRelocated: ({ from, service, to }) => `Service ${service} déplacé de ${from} vers ${to}`,
  RelocationFailed: ({ from, service, to }) => `Service ${service} non déplacé de ${from} vers ${to}`,
  RelocationCancelled: ({ from, service, to }) => `Déplacement du service ${service} de ${from} vers ${to} annulé`,
  FormerAccountDeleted: ({ server, service }) => `Ancien compte du service ${service} supprimé sur ${server}`,
  UnmatchedMailChanged: ({ service }) =>
    `Modification du traitement des e-mails pour des adresses inconnues du service ${service}`,
  SiteRedirectsChanged: ({ service }) => `Redirections web du service ${service} modifiées`,
  IpAddressGiven: ({ ip, service }) => `Adresse IP ${ip} attribuée au service ${service}`,
  IpAddressReturned: ({ ip, service }) => `Adresse IP ${ip} retirée du service ${service}`,
  ConnectionsSwitched: ({ connection, isOpen, service }) =>
    `${isOpen ? "Autorisées" : "Bloquées"} pour le service ${service} : ${vocabulary.machineConnection[connection]}`,
  AddressNamed: ({ address, name, service }) =>
    name === null
      ? `Réinitialisation du DNS inverse de ${address} du service ${service}`
      : `DNS inverse de ${address} du service ${service} défini sur ${name}`,
  ServiceSetUp: ({ service }) => `Mise en place du service ${service}`,
  ServiceSuspended: ({ service }) => `Suspension du service ${service}`,
  ServiceUnsuspended: ({ service }) => `Réactivation du service ${service}`,
  ServiceTerminated: ({ service }) => `Suppression du service ${service}`,
  ServiceChanged: ({ service }) => `Changement de formule du service ${service} sur son panneau`,
  ServicePasswordChanged: ({ service }) => `Changement du mot de passe du service ${service}`,
  PanelEntered: ({ service }) => `Connexion au panneau du service ${service}`,
  ServiceUserChanged: ({ service }) => `Transfert du service ${service} à son nouvel utilisateur sur le panneau`,
  MachineStarted: ({ service }) => `Démarrage de la machine du service ${service}`,
  MachineShutDown: ({ service }) => `Arrêt de la machine du service ${service}`,
  MachineRestarted: ({ service }) => `Redémarrage de la machine du service ${service}`,
  MachineReinstalled: ({ service }) => `Réinstallation de la machine du service ${service}`,
  ForwardConsentAsked: ({ to }) => `Demande d’accord à ${to} pour une redirection d’e-mails`,
  ForwardConsentGiven: ({ by }) => `Accord de ${by} pour une redirection d’e-mails`,
  ForwardConsentDeclined: ({ by }) => `Refus de ${by} pour une redirection d’e-mails`,
  LicenseReleased: ({ service }) => `Licence du service ${service} libérée de son emplacement`,
  LicenseKeyReplaced: ({ service }) => `Clé de licence du service ${service} remplacée`,
  PassGiven: ({ service, to, until }) =>
    `Envoi à ${to} d’un lien vers le panneau de contrôle de ${service}, valable jusqu’au ${format.moment(until)}`,
  PassWithdrawn: ({ service, to }) => `Fin de l’accès de ${to} au panneau de contrôle de ${service}`,
  PassUsed: ({ by, service }) => `Connexion au panneau de contrôle de ${service} avec le lien destiné à ${by}`,
  CancellationRequested: ({ endsOn, service }) => `Fin du service ${service} fixée au ${format.day(endsOn)}`,
  CancellationDismissed: ({ service }) => `Annulation de la résiliation du service ${service}`,
  UsageLimitSet: ({ limit, service }) =>
    limit === null
      ? `Suppression de la limite de consommation du service ${service}`
      : `Consommation du service ${service} limitée à ${format.money(limit)} par mois`,
  UsageReported: ({ service }) => `Consommation du service ${service} communiquée`,
  DueDayMoved: ({ service, due }) =>
    `Facturation du service ${service} jusqu’à sa nouvelle échéance, le ${format.day(due)}`,
  UpgradeApplied: ({ service }) => `Changement de formule du service ${service}`,
  ChangePlanned: ({ service, startsOn }) =>
    `Autre formule prévue pour le service ${service} à partir du ${format.day(startsOn)}`,
  ChangeWithdrawn: ({ service }) => `Annulation de la modification du service ${service}`,
  ServiceTakenOver: ({ service }) => `Reprise du service ${service} depuis son serveur`,
  ServiceLost: ({ service }) => `Fin du service ${service} : aucun compte sur son serveur`,
  UnenteredHidden: ({ names }) => `${format.list(names)} masqué parmi ce qui reste à saisir`,
  UnenteredShown: ({ names }) => `${format.list(names)} affiché à nouveau parmi ce qui reste à saisir`,
  ServiceCorrected: ({ service }) => `Alignement du service ${service} sur son serveur`,
  ServiceEntered: ({ service }) => `Service ${service} saisi à la main`,
  ServiceHandedOver: ({ service, from, to }) => `Service ${service} transféré de ${from} à ${to}`,
  PricesChanged: ({ of, count, day }) =>
    of === "Services"
      ? plural(format.count(count), {
          one: `Planification d’un nouveau prix pour ${format.number(count)} service au ${format.day(day)}`,
          many: `Planification de nouveaux prix pour ${format.number(count)} de services au ${format.day(day)}`,
          other: `Planification de nouveaux prix pour ${format.number(count)} services au ${format.day(day)}`,
        })
      : plural(format.count(count), {
          one: `Planification d’un nouveau prix pour ${format.number(count)} domaine au ${format.day(day)}`,
          many: `Planification de nouveaux prix pour ${format.number(count)} de domaines au ${format.day(day)}`,
          other: `Planification de nouveaux prix pour ${format.number(count)} domaines au ${format.day(day)}`,
        }),
  PriceChangeWithdrawn: ({ of, count, day }) =>
    of === "Services"
      ? plural(format.count(count), {
          one: `Retrait du nouveau prix de ${format.number(count)} service au ${format.day(day)}`,
          many: `Retrait des nouveaux prix de ${format.number(count)} de services au ${format.day(day)}`,
          other: `Retrait des nouveaux prix de ${format.number(count)} services au ${format.day(day)}`,
        })
      : plural(format.count(count), {
          one: `Retrait du nouveau prix de ${format.number(count)} domaine au ${format.day(day)}`,
          many: `Retrait des nouveaux prix de ${format.number(count)} de domaines au ${format.day(day)}`,
          other: `Retrait des nouveaux prix de ${format.number(count)} domaines au ${format.day(day)}`,
        }),
  DomainEdited: ({ changes, domain }) =>
    different(
      inWords,
      `Modification du domaine ${format.host(domain)}`,
      ({ field }) => vocabulary.domainField[field],
      changes,
    ),
  TransferPrepared: ({ domain }) => `Code de transfert de ${format.host(domain)} ajouté`,
  DomainEntered: ({ domain }) => `Domaine ${format.host(domain)} saisi à la main`,
  DomainHandedOver: ({ domain, from, to }) => `Domaine ${format.host(domain)} transféré de ${from} à ${to}`,
  DomainRenewedByOther: ({ domain, until }) =>
    `Domaine ${format.host(domain)} renouvelé jusqu’au ${format.day(until)}, payé par quelqu’un d’autre`,
  DomainOffered: ({ domain, to, until }) =>
    `Domaine ${format.host(domain)} proposé à ${to} jusqu’au ${format.day(until)}`,
  DomainOfferWithdrawn: ({ domain, to }) => `Retrait de la proposition du domaine ${format.host(domain)} à ${to}`,
  DomainOfferDeclined: ({ domain, to }) => `Reprise du domaine ${format.host(domain)} refusée : ${to}`,
  RegistrantSettled: ({ domain, isAgreed }) =>
    isAgreed
      ? `Changement de titulaire du domaine ${format.host(domain)} terminé`
      : `Titulaire du domaine ${format.host(domain)} conservé, faute d’accord`,
  DomainDifferenceSettled: ({ difference, domain, side }) => {
    const { found, recorded } = sidesOf(difference, { format, messages: { vocabulary } });
    const named = vocabulary.domainFact[difference._tag];
    return side === "registrar"
      ? `Données du bureau d’enregistrement reprises pour le domaine ${format.host(domain)} : ${named}, ${found} au lieu de ${recorded}`
      : `Données enregistrées du domaine ${format.host(domain)} conservées : ${named}, ${recorded} au lieu de ${found}`;
  },
  CodeLinkSent: ({ domain, to, until }) =>
    `Lien vers le code de transfert du domaine ${format.host(domain)} envoyé à ${to}, valable jusqu’au ${format.day(until)}`,
  CodeLinkWithdrawn: ({ domain, to }) =>
    `Lien vers le code de transfert du domaine ${format.host(domain)} envoyé à ${to} annulé`,
  DomainOrderSent: ({ domain, to, work }) =>
    `Commande envoyée à ${to} : ${vocabulary.leftWork[work](format.host(domain))}`,
  DomainOrderCodeShown: ({ domain, to }) =>
    `Code de transfert du domaine ${format.host(domain)} consulté par ${to} avec le lien d’une commande`,
  DomainOrderDone: ({ by, domain, work }) =>
    `Commande exécutée par ${by} : ${vocabulary.leftWork[work](format.host(domain))}`,
  DomainOrderDeclined: ({ by, domain, reason, work }) =>
    `Commande refusée par ${by} : ${vocabulary.leftWork[work](format.host(domain))}, ${reason}`,
  DomainActed: ({ domain, action }) =>
    ({
      register: `Enregistrement du domaine ${format.host(domain)}`,
      transfer: `Début du transfert du domaine ${format.host(domain)}`,
      renew: `Renouvellement du domaine ${format.host(domain)}`,
      sync: `Synchronisation du domaine ${format.host(domain)} avec le bureau d’enregistrement`,
      nameservers: `Changement des serveurs de noms du domaine ${format.host(domain)}`,
      lock: `Verrouillage du domaine ${format.host(domain)} contre les transferts`,
      unlock: `Déverrouillage du domaine ${format.host(domain)} pour un transfert`,
      authCode: `Obtention du code de transfert du domaine ${format.host(domain)}`,
      contacts: `Modification des contacts du domaine ${format.host(domain)}`,
      verification: `Demande au titulaire du domaine ${format.host(domain)} de confirmer son adresse e-mail`,
      records: `Modification des enregistrements DNS du domaine ${format.host(domain)}`,
      forwards: `Modification de la redirection d’e-mails du domaine ${format.host(domain)}`,
      idProtection: `Réglage de la protection des données du titulaire du domaine ${format.host(domain)}`,
      hosts: `Modification des serveurs de noms sous le domaine ${format.host(domain)}`,
      sign: `Activation de DNSSEC pour ${format.host(domain)}`,
      unsign: `Désactivation de DNSSEC pour ${format.host(domain)}`,
      recall: `Arrêt du transfert de ${format.host(domain)}`,
      release: `Remise du domaine ${format.host(domain)} à un autre bureau d’enregistrement`,
      removal: `Suppression du domaine ${format.host(domain)} demandée`,
    })[action],
  ZoneChanged: ({ domain, ...change }) => {
    const { named, way } = outlineOf(change);
    const what = listed(format, named);
    return {
      added: `Ajout d’enregistrements DNS du domaine ${format.host(domain)} : ${what}`,
      removed: `Suppression d’enregistrements DNS du domaine ${format.host(domain)} : ${what}`,
      changed: `Modification d’enregistrements DNS du domaine ${format.host(domain)} : ${what}`,
    }[way];
  },
  RecordsCopied: ({ added, domain }) => {
    const what = listed(format, outlineOf({ added, removed: [] }).named);
    return `Copie d’enregistrements DNS du domaine ${format.host(domain)} vers son hébergement : ${what}`;
  },
  AutoRenewChanged: ({ domain, on }) =>
    `${on ? "Activation" : "Désactivation"} du renouvellement automatique du domaine ${format.host(domain)}`,
  DomainExtraOrdered: ({ domain, extra }) =>
    `Commande de l’option « ${vocabulary.domainExtra[extra]} » pour le domaine ${format.host(domain)}`,
  DomainExtraEnded: ({ domain, endsOn, extra }) =>
    `Fin de l’option « ${vocabulary.domainExtra[extra]} » du domaine ${format.host(domain)} le ${format.day(endsOn)}`,
  DomainsDiffer: ({ domains }) =>
    `Écarts constatés avec les bureaux d’enregistrement : ${plural(format.count(domains), { one: `${format.number(domains)} domaine`, many: `${format.number(domains)} de domaines`, other: `${format.number(domains)} domaines` })}`,
  AffiliateJoined: () => "Adhésion au programme d’affiliation",
  AffiliateCodeChanged: ({ from, to }) => `Code d’affiliation modifié de ${from} en ${to}`,
  SelfBillingAgreed: ({ isTaxed, taxNumber }) =>
    `Autofacturation acceptée, n° fiscal ${taxNumber}, ${isTaxed ? "avec TVA" : "sans TVA"}`,
  SelfBillingEnded: () => "Autofacturation arrêtée",
  AffiliateStopped: () => "Affilié suspendu",
  AffiliateResumed: () => "Affilié réactivé",
  PayoutRequested: ({ account, amount, kind }) =>
    `Demande de retrait de ${format.money(amount)} vers le compte bancaire ${account.ending} (${vocabulary.payoutSource[kind]})`,
  PayoutWithdrawn: ({ amount }) => `Annulation de la demande de retrait de ${format.money(amount)}`,
  CreditSentBack: ({ amount, invoice: number, note }) =>
    `Demande de remboursement de ${format.money(amount)} de l’avoir ${note} sur la facture ${number}`,
  CreditNotSentBack: ({ amount, invoice: number, note }) =>
    `Refus du remboursement de ${format.money(amount)} de l’avoir ${note} sur la facture ${number}`,
  PayoutDeclined: ({ amount, reason }) => `Refus du retrait de ${format.money(amount)} : ${reason}`,
  CommissionPaid: ({ amount }) => `Versement de ${format.money(amount)} de commission en crédit`,
  CommissionApproved: ({ amount }) => `Validation de ${format.money(amount)} de commission`,
  CommissionReversed: ({ amount }) => `Reprise de ${format.money(amount)} de commission`,
  CommissionSettled: ({ amount, reference }) =>
    `Versement de ${format.money(amount)} de commission consigné (${reference})`,
  BillableAdded: ({ billable }) => `Ajout de l’élément à facturer « ${billable} »`,
  BillableEdited: ({ billable, cost }) =>
    cost === null
      ? `Modification de l’élément à facturer « ${billable} »`
      : `Modification de l’élément à facturer « ${billable} » : ${format.money(cost.before)} → ${format.money(cost.after)}`,
  BillableStopped: ({ billable }) => `Arrêt de l’élément à facturer « ${billable} »`,
  BillableDeleted: ({ billable }) => `Suppression de l’élément à facturer « ${billable} »`,
  ExpenseAdded: ({ amount, expense, supplier }) =>
    `Ajout de la dépense « ${expense} » chez ${supplier} : ${format.money(amount)}`,
  ExpenseEdited: ({ amount, expense, supplier }) =>
    `Modification de la dépense « ${expense} » chez ${supplier} : ${format.money(amount)}`,
  ExpenseDeleted: ({ amount, expense, supplier }) =>
    `Suppression de la dépense « ${expense} » chez ${supplier} : ${format.money(amount)}`,
  ExpenseFileAdded: ({ expense, file }) => `Ajout de ${file} à la dépense « ${expense} »`,
  ExpenseFileRemoved: ({ expense, file }) => `Suppression de ${file} de la dépense « ${expense} »`,
  QuoteDelivered: ({ quote }) => `Envoi du devis ${quote}`,
  QuoteMade: ({ quote, recipient, until }) =>
    recipient === null
      ? `Devis ${quote} établi pour le titulaire du compte, valable jusqu’au ${format.day(until)}`
      : `Devis ${quote} envoyé à ${recipient}, valable jusqu’au ${format.day(until)}`,
  QuoteTaken: ({ quote }) => `Devis ${quote} repris dans le compte`,
  QuoteMessaged: ({ quote }) => `Message au sujet du devis ${quote}`,
  QuoteChangeRequested: ({ quote }) => `Demande de modification du devis ${quote}`,
  QuoteRenewalRequested: ({ quote }) => `Nouvelle demande du devis ${quote}`,
  QuoteAccepted: ({ quote, invoice: number }) => `Acceptation du devis ${quote}, facture ${number}`,
  QuoteOpened: ({ quote }) => `Ouverture du devis ${quote}`,
  QuoteDeclined: ({ quote }) => `Refus du devis ${quote}`,
  CampaignMoved: ({ name, status }) => `Campagne « ${name} » : ${vocabulary.campaignStatus[status]}`,
  QuoteHeld: ({ quote }) => `Mise en attente du devis ${quote}`,
  QuoteWithdrawn: ({ quote }) => `Retrait du devis ${quote}`,
  ProjectCreated: ({ project }) => `Création du projet « ${project} »`,
  ProjectEdited: ({ changes, project }) =>
    different(inWords, `Modification du projet « ${project} »`, ({ field }) => vocabulary.projectField[field], changes),
  ProjectDeleted: ({ project }) => `Suppression du projet « ${project} »`,
  TaskAdded: ({ project, projectTask: task }) => `Ajout de la tâche « ${task} » au projet « ${project} »`,
  TaskEdited: ({ project, projectTask: task }) => `Modification de la tâche « ${task} » du projet « ${project} »`,
  TaskDone: ({ project, projectTask: task }) => `Tâche « ${task} » du projet « ${project} » marquée comme terminée`,
  TaskReopened: ({ project, projectTask: task }) =>
    `Tâche « ${task} » du projet « ${project} » marquée comme non terminée`,
  TaskRemoved: ({ project, projectTask: task }) => `Suppression de la tâche « ${task} » du projet « ${project} »`,
  TasksArranged: ({ project }) => `Nouvel ordre des tâches du projet « ${project} »`,
  TaskListTaken: ({ list, project }) => `Ajout des tâches de la liste « ${list} » au projet « ${project} »`,
  TimerStarted: ({ project }) => `Démarrage d’un chronomètre dans le projet « ${project} »`,
  TimerStopped: ({ minutes, project }) =>
    `Arrêt d’un chronomètre dans le projet « ${project} » après ${format.minutes(minutes)}`,
  TimeEntered: ({ minutes, project }) =>
    `Saisie de ${format.minutes(minutes)} de travail dans le projet « ${project} »`,
  TimeEdited: ({ project }) => `Modification du temps passé dans le projet « ${project} »`,
  TimeRemoved: ({ project }) => `Suppression du temps passé dans le projet « ${project} »`,
  TimeBilled: ({ amount, minutes, project }) =>
    `Facturation de ${format.minutes(minutes)} de travail du projet « ${project} » pour ${format.money(amount)}`,
  ProjectFileAdded: ({ file, project }) => `Ajout de ${file} au projet « ${project} »`,
  ProjectFileRemoved: ({ file, project }) => `Suppression de ${file} du projet « ${project} »`,
  ProjectNoted: ({ project }) => `Message à l’équipe dans le projet « ${project} »`,
  ProjectMessaged: ({ project }) => `Message au client dans le projet « ${project} »`,
  ProjectAnswered: ({ project }) => `Message dans le projet « ${project} »`,
  TaskConfirmed: ({ project, projectTask: task }) => `Confirmation de la tâche « ${task} » du projet « ${project} »`,
  TaskReturned: ({ project, projectTask: task }) => `Renvoi de la tâche « ${task} » du projet « ${project} »`,
  ProjectTicketLinked: ({ project, ticket }) => `Liaison de la demande ${ticket} au projet « ${project} »`,
  ProjectTicketUnlinked: ({ project, ticket }) =>
    `Suppression du lien entre la demande ${ticket} et le projet « ${project} »`,
  ProjectInvoiceLinked: ({ invoice: number, project }) => `Liaison de la facture ${number} au projet « ${project} »`,
  ProjectInvoiceUnlinked: ({ invoice: number, project }) =>
    `Suppression du lien entre la facture ${number} et le projet « ${project} »`,
  MessageSent: ({ subject, customers }) =>
    `Envoi du message « ${subject} » à ${plural(format.count(customers), {
      one: `${format.number(customers)} client`,
      many: `${format.number(customers)} de clients`,
      other: `${format.number(customers)} clients`,
    })}`,
  MessageTakenBack: ({ subject }) => `Message « ${subject} » annulé avant son envoi`,
  TicketOpened: ({ ticket }) => `Ouverture de la demande ${ticket}`,
  TicketReplied: ({ ticket }) => `Réponse à la demande ${ticket}`,
  TicketNoted: ({ ticket }) => `Ajout d’une note interne à la demande ${ticket}`,
  TicketMailAdmitted: ({ sender, ticket }) => `E-mail de ${sender} accepté dans la demande ${ticket}`,
  TicketMailDismissed: ({ sender, ticket }) => `E-mail de ${sender} refusé dans la demande ${ticket}`,
  TicketEdited: ({ ticket, changes }) =>
    different(inWords, `Modification de la demande ${ticket}`, ({ field }) => vocabulary.ticketField[field], changes),
  TicketFieldsChanged: ({ fields, ticket }) =>
    `Modification de ${format.list(Array.map(fields, (name) => `« ${name} »`))} dans la demande ${ticket}`,
  TicketFieldPasswordShown: ({ field, ticket }) =>
    `Consultation du mot de passe sous « ${field} » dans la demande ${ticket}`,
  TicketDeleted: ({ ticket }) => `Suppression de la demande ${ticket}`,
  TicketsMerged: ({ ticket, merged }) => `Fusion de ${format.list(merged)} avec la demande ${ticket}`,
  TicketsSeparated: ({ ticket, other }) => `Séparation de la demande ${ticket} et de ${other}`,
  TicketSplit: ({ ticket, into }) => `Déplacement de messages de la demande ${ticket} vers la nouvelle demande ${into}`,
  TicketRedacted: ({ ticket }) => `Caviardage de texte dans la demande ${ticket}`,
  TicketMessageDeleted: ({ ticket }) => `Suppression d’un message de la demande ${ticket}`,
  TicketRuled: ({ rule, ticket }) => `Application de la règle « ${rule} » à la demande ${ticket}`,
  TicketReplyDue: ({ ticket }) => `Rappel à l’équipe : réponse attendue à la demande ${ticket}`,
  TicketPlanned: ({ ticket }) => `Planification d’une action pour la demande ${ticket}`,
  TicketPlanSettled: ({ state, ticket }) =>
    ({
      done: `Exécution de l’action planifiée pour la demande ${ticket}`,
      dropped: `Annulation de l’action planifiée pour la demande ${ticket}`,
      unmet: `Action planifiée non exécutée pour la demande ${ticket} : conditions non remplies`,
      failed: `Échec de l’action planifiée pour la demande ${ticket}`,
    })[state],
  TicketJudged: ({ ticket }) => `Évaluation de l’assistance dans la demande ${ticket}`,
  TicketLinkSent: ({ ticket }) => `Envoi d’un nouveau lien vers la demande ${ticket}`,
  TicketsClaimed: ({ tickets }) => `Reprise dans le compte des demandes antérieures : ${format.list(tickets)}`,
  TicketClosed: ({ ticket }) => `Fermeture de la demande ${ticket}`,
  TicketReopened: ({ ticket }) => `Réouverture de la demande ${ticket}`,
  AccountCreated: ({ signUp }) =>
    signUp === undefined ? "Création du compte" : `Création du compte (${signedUpWith(format, signUp)})`,
  AccountClosed: () => "Fermeture du compte",
  ClosurePlanned: ({ closesOn, erasesOn }) =>
    erasesOn === null
      ? `Fermeture du compte prévue le ${format.day(closesOn)}`
      : `Fermeture du compte prévue le ${format.day(closesOn)} ; effacement des données le ${format.day(erasesOn)}`,
  ClosureWithdrawn: () => "Abandon de la fermeture du compte",
  DataRequested: ({ dueOn, kind }) =>
    `Demande : ${vocabulary.dataRequestKind[kind]} ; réponse avant le ${format.day(dueOn)}`,
  DataRequestWithdrawn: ({ kind }) => `Demande annulée : ${vocabulary.dataRequestKind[kind]}`,
  DataRequestAnswered: ({ isGranted, kind }) =>
    `${isGranted ? "Demande traitée" : "Demande refusée"} : ${vocabulary.dataRequestKind[kind]}`,
  DataRequestPostponed: ({ kind, until }) =>
    `Demande reportée au ${format.day(until)} : ${vocabulary.dataRequestKind[kind]}`,
  ErasurePlanned: ({ day }) =>
    day === null ? "Date d’effacement du client retirée" : `Effacement du client prévu le ${format.day(day)}`,
  CustomerErased: () => "Effacement du client ; comptabilité conservée",
  CustomersMerged: ({ from }) => `Fusion du compte ${from} dans celui-ci`,
  CustomersSplit: ({ from }) => `Compte de nouveau séparé de ${from}`,
  DuplicateIgnored: () => "Signalé comme client distinct d’un autre compte",
  DuplicateRestored: () => "De nouveau signalé comme doublon possible d’un autre compte",
  AccountMarked: ({ status }) =>
    ({ active: "Client marqué comme actif", inactive: "Client marqué comme inactif" })[status],
  AccountEntered: () => "Passage à ce compte",
  AccountJoined: () => "Acceptation de l’invitation au compte",
  AccountLeft: () => "Départ du compte",
  InvitationDeclined: ({ name }) => `Invitation refusée : ${name}`,
  InvitationWanted: ({ name }) => `Nouvelle invitation demandée : ${name}`,
  PermissionsRequested: ({ name, permissions }) => `Droits demandés par ${name} : ${allowed(format, permissions)}`,
  PermissionsGranted: ({ name, permissions, until }) =>
    until === null
      ? `Droits accordés à ${name} : ${allowed(format, permissions)}`
      : `Droits accordés à ${name} jusqu’au ${format.instant(until)} : ${allowed(format, permissions)}`,
  PermissionsDeclined: ({ name }) => `Droits refusés à ${name}`,
  PermissionsEnded: ({ name }) => `Droits temporaires de ${name} retirés`,
  AccountOffered: ({ name, until }) => `Compte proposé à ${name} jusqu’au ${format.day(until)}`,
  OfferWithdrawn: ({ name }) => `Retrait de la proposition du compte à ${name}`,
  OfferDeclined: ({ name }) => `Reprise du compte refusée : ${name}`,
  OwnerChanged: ({ owner }) => `Compte cédé à ${owner}`,
  ProfileChanged: ({ changes }) =>
    different(
      inWords,
      "Modification des informations du compte",
      ({ field }) => vocabulary.profileField[field],
      changes,
    ),
  TermChanged: ({ on, term }) =>
    on ? `Condition convenue : ${vocabulary.term[term]}` : `Condition retirée : ${vocabulary.term[term]}`,
  GroupChanged: ({ group }) =>
    group === null ? "Client retiré de son groupe" : `Client placé dans le groupe « ${group} »`,
  FieldPasswordShown: ({ field }) => `Consultation du mot de passe sous « ${field} »`,
  PayerChanged: ({ payer }) =>
    payer === null ? "Factures de nouveau au nom du client" : `Factures au nom de ${payer}`,
  MailsChosen: () => "Modification des e-mails à recevoir",
  CreditUseChosen: ({ isAutomatic }) =>
    isAutomatic
      ? "Le crédit est utilisé pour les nouvelles factures"
      : "Le crédit n’est plus utilisé pour les nouvelles factures",
  ReceivingChosen: () => "Modification du mode de réception des factures",
  ConsentGiven: ({ choice, words }) => {
    const said =
      choice === "all"
        ? "Accord pour les actualités et les offres"
        : "Accord pour les actualités et les offres une fois par trimestre";
    return words === null ? said : `${said} : « ${words} »`;
  },
  ConsentWithdrawn: ({ list }) =>
    list === undefined
      ? "Retrait de l’accord pour les actualités et les offres"
      : `Retrait de l’accord pour les actualités et les offres par désinscription sur ${list}`,
  MailingListOrdered: ({ list }) => `Lancement de la comparaison des clients avec ${list}`,
  EmailChanged: ({ email }) => `Remplacement de l’adresse e-mail par ${email}`,
  EmailChangeRequested: ({ email }) => `Demande de remplacement de l’adresse e-mail par ${email}`,
  EmailRestored: ({ email }) => `Reprise de l’adresse e-mail ${email}`,
  EmailVerified: () => "Confirmation de l’adresse e-mail",
  TaxIdConfirmed: ({ taxId }) => `Confirmation du numéro ${taxId} par l’administration fiscale`,
  TaxIdUnknown: ({ taxId }) => `Numéro ${taxId} inconnu de l’administration fiscale`,
  PasswordChanged: () => "Changement du mot de passe",
  PasswordRemoved: () => "Suppression du mot de passe",
  MailCodesAllowed: () => "Activation des codes de connexion par e-mail",
  MailCodesForbidden: () => "Désactivation des codes de connexion par e-mail",
  SignInNoticesChosen: ({ notices }) => `Choix des e-mails sur la connexion : ${noticed(format, notices)}`,
  PersonConfirmed: () => "Identité confirmée de nouveau",
  PasswordResetRequested: () => "Demande de réinitialisation du mot de passe",
  TotpEnabled: () => "Configuration d’une application d’authentification",
  TotpDisabled: () => "Retrait de l’application d’authentification",
  PasskeyAdded: ({ name }) => `Ajout de la clé d’accès ${name}`,
  PasskeyRemoved: ({ name }) => `Suppression de la clé d’accès ${name}`,
  SecondStepAdded: ({ name }) => `Ajout de la deuxième étape ${name}`,
  SecondStepRemoved: ({ name }) => `Suppression de la deuxième étape ${name}`,
  RecoveryCodesRenewed: () => "Création de nouveaux codes de récupération",
  RecoveryCodeUsed: () => "Utilisation d’un code de récupération",
  SecondStepsRemoved: () => "Retrait de la connexion en deux étapes",
  LetIn: ({ device: from }) => `Connexion autorisée depuis un autre appareil : ${device(from)}`,
  LetInRefused: ({ device: from }) => `Autorisation refusée : ${device(from)}`,
  SecondStepsEnding: ({ reason }) => `Fin demandée de la connexion en deux étapes : ${reason}`,
  SecondStepsKept: () => "Maintien de la connexion en deux étapes",
  SignedIn: ({ device: from, ways }) => `Connexion : ${device(from)}${signedInWith(format, ways)}`,
  SignInFailed: ({ device: from, guessed }) =>
    `Échec de la connexion : ${device(from)} (${vocabulary.guessed[guessed]})`,
  SessionsEnded: ({ name, sessions }) =>
    `Déconnexion de ${name} à ${plural(format.count(sessions), { one: `${format.number(sessions)} endroit`, many: `${format.number(sessions)} d’endroits`, other: `${format.number(sessions)} endroits` })}`,
  EntryLinkMade: ({ name }) => `Création d’un lien de connexion pour ${name}`,
  PhonePinMade: () => "Création d’un code téléphonique",
  IdentityConnected: ({ name }) => `Association d’un compte ${name}`,
  IdentityDisconnected: ({ name }) => `Dissociation du compte ${name}`,
  ApplicationAllowed: ({ name }) => `Autorisation de l’application ${name}`,
  ApplicationWithdrawn: ({ name }) => `Retrait de l’autorisation de ${name}`,
  ApplicationSecretRenewed: ({ name }) => `Renouvellement du secret de ${name}`,
  ApiKeyReplaced: (replaced) => keyReplaced(format, "clé d’API", replaced),
  AccountKeyReplaced: (replaced) => keyReplaced(format, "clé d’API du compte", replaced),
  SecretReplaced: ({ name, secret }) => `Remplacement de « ${secret} » de ${name}`,
  SigningKeyReplaced: () => "Remplacement de la clé de signature pour les applications",
  CalendarShared: () => "Création de l’adresse iCal du calendrier",
  CalendarUnshared: () => "Révocation de l’adresse iCal du calendrier",
  ColleagueLeft: ({ name }) => `Blocage du compte d’administration ${name}`,
  SiteClosingPlanned: ({ endsAt, startsAt }) =>
    endsAt === null
      ? `Fermeture des pages planifiée à partir du ${format.instant(startsAt)}`
      : `Fermeture des pages planifiée : ${format.instants({ from: startsAt, until: endsAt })}`,
  SiteClosingDropped: ({ startsAt }) => `Fermeture des pages prévue le ${format.instant(startsAt)} annulée`,
  SiteOpened: () => "Pages ouvertes aux clients",
  ColleagueLeaving: ({ at, name }) => `Blocage du compte d’administration ${name} prévu le ${format.instant(at)}`,
  ColleagueStays: ({ name }) => `Annulation du blocage prévu du compte d’administration ${name}`,
  ColleagueReturned: ({ name }) => `Déblocage du compte d’administration ${name}`,
  ColleagueArrived: ({ role, service }) => `Première connexion par ${service}, avec le rôle ${role}`,
  RoleGivenByService: ({ role, service }) => `Rôle ${role} attribué par ${service}`,
  EmergencyAccountSet: ({ name, on }) =>
    on
      ? `Compte d’administration ${name} défini comme compte de secours`
      : `Compte d’administration ${name} retiré des comptes de secours`,
  AccessRequested: () => "Droits supplémentaires demandés",
  AccessDeclined: ({ name }) => `Demande de droits du compte d’administration ${name} refusée`,
  LookedAsRole: ({ name }) => `Affichage de l’administration selon le rôle ${name}`,
  PhonePinCompared: ({ isRight }) => (isRight ? "Code téléphonique exact" : "Code téléphonique erroné"),
  PhoneCodeSent: () => "Envoi d’un code pour un appel",
  PhoneCodeCompared: ({ isRight }) => (isRight ? "Code pour un appel exact" : "Code pour un appel erroné"),
  EntryLinksAllowed: ({ on }) =>
    on ? "Autorisation des liens de connexion" : "Retrait de l’autorisation des liens de connexion",
  SignInServiceSwitched: ({ on, service }) =>
    on ? `Connexion avec ${service} proposée` : `Connexion avec ${service} arrêtée`,
  MailsSwitched: ({ on }) => (on ? "Reprise de l’envoi des e-mails" : "Arrêt de l’envoi des e-mails"),
  MailReturned: ({ reason, recipient }) => `E-mail à ${recipient} retourné : ${reason}`,
  VisitorBlocked: ({ network }) => `Connexion de l’équipe depuis ${network} bloquée temporairement : trop d’échecs`,
  ErrandBegun: ({ as, mayChange, minutes, reason }) => {
    const errand = `Compte ouvert en tant que ${as} pour ${format.minutes(minutes)}, ${mayChange ? "avec modifications" : "en lecture seule"}`;
    return reason === "" ? errand : `${errand} : ${reason}`;
  },
  TodoAdded: ({ todo }) => `Ajout de la tâche « ${todo} »`,
  TodoEdited: ({ todo }) => `Modification de la tâche « ${todo} »`,
  TodoHanded: ({ from, to, todo }) => {
    if (to === null)
      return from === null ? `Tâche « ${todo} » laissée à toute l’équipe` : `Tâche « ${todo} » retirée à ${from.name}`;
    return from === null
      ? `Tâche « ${todo} » confiée à ${to.name}`
      : `Tâche « ${todo} » transférée de ${from.name} à ${to.name}`;
  },
  TodoDone: ({ todo }) => `Tâche « ${todo} » marquée comme terminée`,
  TodoReopened: ({ todo }) => `Tâche « ${todo} » marquée comme non terminée`,
  TodoStepHanded: ({ from, step, to, todo }) => {
    if (to === null) return `Étape « ${step} » rendue au responsable de la tâche « ${todo} »`;
    return from === null
      ? `Étape « ${step} » de la tâche « ${todo} » confiée à ${to.name}`
      : `Étape « ${step} » de la tâche « ${todo} » transférée de ${from.name} à ${to.name}`;
  },
  TodoStepDone: ({ step, todo }) => `Étape « ${step} » de la tâche « ${todo} » marquée comme terminée`,
  TodoStepReopened: ({ step, todo }) => `Étape « ${step} » de la tâche « ${todo} » marquée comme non terminée`,
  TodoRemoved: ({ todo }) => `Suppression de la tâche « ${todo} »`,
  RecordSaved: ({ record, name }) => `Enregistrement : ${records[record]} « ${name} »`,
  IssueTold: ({ name, status }) => `Incident réseau « ${name} » : ${vocabulary.issueStatus[status]}`,
  PageAdded: ({ name }) => `Page « ${name} » créée`,
  PagePublished: ({ name, number }) => `Version ${number} de la page « ${name} » publiée`,
  PageWithdrawn: ({ name }) => `Page « ${name} » retirée`,
  VersionReleased: ({ name, number }) =>
    number === null ? `Nouvelle version de « ${name} »` : `Version ${number} de « ${name} » publiée`,
  VersionWithdrawn: ({ name, number }) =>
    number === null ? `Version de « ${name} » retirée` : `Version ${number} de « ${name} » retirée`,
  VersionOffered: ({ name, number }) =>
    number === null
      ? `Version de « ${name} » proposée à nouveau`
      : `Version ${number} de « ${name} » proposée à nouveau`,
  IssueCompensated: ({ customers, name, share }) =>
    `Crédit de ${format.rate(share)} du prix mensuel pour l’incident réseau « ${name} », clients : ${format.number(customers)}`,
  FollowingChanged: () => "Modification des notifications sur le réseau",
  NameWatched: ({ domain }) => `Surveillance du domaine ${format.host(domain)} commencée`,
  NameUnwatched: ({ domain }) => `Surveillance du domaine ${format.host(domain)} arrêtée`,
  WatchedNameFree: ({ domain }) => `Domaine surveillé ${format.host(domain)} disponible`,
  StockAwaited: ({ name, quantity }) =>
    `Inscription sur la liste d’attente : ${format.number(quantity)}\u00a0× ${name}`,
  StockForgone: ({ name }) => `Retrait de la liste d’attente : ${name}`,
  StockKept: ({ name, quantity, until }) =>
    `Réservé pour la liste d’attente jusqu’au ${format.instant(until)} : ${format.number(quantity)}\u00a0× ${name}`,
  StockReleased: ({ name, quantity }) =>
    `Réservation pour la liste d’attente expirée : ${format.number(quantity)}\u00a0× ${name}`,
  IssueFollowed: ({ name }) => `Abonnement à l’incident réseau « ${name} »`,
  IssueUnfollowed: ({ name }) => `Désabonnement de l’incident réseau « ${name} »`,
  FollowerAdded: () => "Abonnement d’un visiteur à l’état du réseau",
  FollowerRemoved: () => "Désabonnement d’un visiteur de l’état du réseau",
  ServerSilent: ({ checks, name }) => `Serveur « ${name} » indisponible : ${asked(format, checks)}`,
  ServerAnswering: ({ checks, name }) => `Serveur « ${name} » de nouveau disponible : ${asked(format, checks)}`,
  ServerEntered: ({ name }) => `Connexion au panneau du serveur « ${name} »`,
  CertificateTrusted: ({ fingerprint, name }) => `Certificat ${fingerprint} du serveur « ${name} » approuvé`,
  RecordDeleted: ({ record, name }) => `Suppression : ${records[record]} « ${name} »`,
  TextReworded: ({ language, text }) => `Texte de page modifié (${endonymOf(language)}) : ${text}`,
  ArticleSaved: ({ name }) => `Article d’aide « ${name} » enregistré`,
  ArticleWritten: ({ language, name }) => `Article d’aide « ${name} » rédigé (${endonymOf(language)})`,
  ArticlePublished: ({ languages, name }) =>
    `Article d’aide « ${name} » publié (${format.list(Array.map(languages, (language) => endonymOf(language)))})`,
  TranslationRemoved: ({ language, name }) =>
    `Traduction de l’article d’aide « ${name} » supprimée (${endonymOf(language)})`,
  RecordsArranged: ({ record }) => `Modification de l’ordre : ${records[record]}`,
  PromotionCodesMade: ({ prefix, count }) =>
    `Création de ${plural(format.count(count), { one: `${format.number(count)} code promotionnel`, many: `${format.number(count)} de codes promotionnels`, other: `${format.number(count)} codes promotionnels` })} au préfixe ${prefix}`,
  ProductTried: ({ name, server }) => `Test de la mise en service de ${name} sur ${server}`,
  CostsChanged: ({ registrar, extensions }) =>
    `Nouveaux coûts chez ${registrar} pour ${plural(format.count(extensions), { one: `${format.number(extensions)} extension`, many: `${format.number(extensions)} d’extensions`, other: `${format.number(extensions)} extensions` })}`,
  PricesAdopted: ({ extensions }) =>
    `Prix de ${plural(format.count(extensions), { one: `${format.number(extensions)} extension`, many: `${format.number(extensions)} d’extensions`, other: `${format.number(extensions)} extensions` })} calculés à partir des coûts`,
  ExtensionsChanged: ({ extensions }) =>
    `Modification groupée de ${plural(format.count(extensions), { one: `${format.number(extensions)} extension`, many: `${format.number(extensions)} d’extensions`, other: `${format.number(extensions)} extensions` })} de domaine`,
  UnionRulesAdded: ({ rules }) =>
    `Ajout de ${format.number(rules)} ${plural(format.count(rules), { one: "règle de taxe", many: "de règles de taxe", other: "règles de taxe" })} pour l’Union européenne`,
  ExchangeRatesTaken: ({ day, pricesFollowed }) =>
    pricesFollowed
      ? `Taux de change publiés du ${format.day(day)} appliqués ; prix ajustés`
      : `Taux de change publiés du ${format.day(day)} appliqués`,
  TaxRateChanged: ({ before, country, rate }) =>
    `Taux de taxe passé de ${format.rate(before)} à ${format.rate(rate)} (${format.country(country)})`,
  JobFailed: ({ task, subject }) =>
    `Échec d’une tâche : ${vocabulary.task[task]}${subject === "" ? "" : ` (${subject})`}`,
  JobRetried: ({ task, subject }) => `Nouvelle tentative : ${vocabulary.task[task]} (${subject})`,
  WorkAssigned: ({ from, kind, subject, to }) => {
    const work = `${vocabulary.queueKind[kind]} (${subject})`;
    if (to === null)
      return from === null ? `Travail laissé à toute l’équipe : ${work}` : `Travail retiré à ${from.name} : ${work}`;
    return from === null
      ? `Travail confié à ${to.name} : ${work}`
      : `Travail transféré de ${from.name} à ${to.name} : ${work}`;
  },
  WorkScheduled: ({ dueOn, kind, subject }) =>
    dueOn === null
      ? `Échéance du travail retirée : ${vocabulary.queueKind[kind]} (${subject})`
      : `Échéance du travail fixée au ${format.day(dueOn)} : ${vocabulary.queueKind[kind]} (${subject})`,
  JobDismissed: ({ task, subject }) => `Abandon d’une tâche en échec : ${vocabulary.task[task]} (${subject})`,
  TaskPostponed: ({ name, note, task, until }) => {
    const what = `${vocabulary.scheduledTask[task]}, ${name}${note === "" ? "" : ` – ${note}`}`;
    return until === null ? `Ignoré une fois : ${what}` : `Reporté au ${format.day(until)} : ${what}`;
  },
  DailyWorkOrdered: ({ tasks }) =>
    tasks === null
      ? "Lancement manuel des tâches quotidiennes"
      : `Lancement manuel d’une partie des tâches quotidiennes : ${dailyTasks(format, tasks)}`,
  HookTested: ({ hook }) => `Envoi d’un test par la notification ${hook}`,
  ExportDownloaded: ({ name }) => `Téléchargement de l’export « ${name} »`,
  ReportDownloaded: ({ report }) => `Téléchargement du rapport « ${report} »`,
  ListExported: ({ kind }) => `Liste exportée : ${vocabulary.takenList[kind]}`,
  ReportsSent: ({ reports }) => `Rapports envoyés : ${reports}`,
  BooksHandedOver: ({ entries, month }) =>
    `Comptabilité remise (${format.month(month)}) : ${plural(format.count(entries), { one: `${format.number(entries)} écriture`, many: `${format.number(entries)} d’écritures`, other: `${format.number(entries)} écritures` })}`,
  BooksTakenBack: ({ month }) => `Remise de la comptabilité annulée (${format.month(month)})`,
  TaxReturnFiled: ({ name, span }) => `Marquée comme déposée : ${name}, ${format.span(span)}`,
  TaxFilingTakenBack: ({ name, span }) => `N’est plus marquée comme déposée : ${name}, ${format.span(span)}`,
  DailyWorkDone: ({ failures, tasks }) => {
    const failed = plural(format.count(failures), {
      one: `${format.number(failures)} échec`,
      many: `${format.number(failures)} d’échecs`,
      other: `${format.number(failures)} échecs`,
    });
    if (tasks === null)
      return failures === 0 ? "Fin des tâches quotidiennes" : `Fin des tâches quotidiennes avec ${failed}`;
    return failures === 0
      ? `Fin d’une partie des tâches quotidiennes : ${dailyTasks(format, tasks)}`
      : `Fin d’une partie des tâches quotidiennes avec ${failed} : ${dailyTasks(format, tasks)}`;
  },
  HostedLooksOrdered: ({ names }) =>
    `Nouvel examen de ${plural(format.count(names), { one: `${format.number(names)} nom de domaine`, many: `${format.number(names)} de noms de domaine`, other: `${format.number(names)} noms de domaine` })} demandé`,
  DomainSyncsOrdered: ({ domains }) =>
    `Synchronisation de ${plural(format.count(domains), { one: `${format.number(domains)} domaine`, many: `${format.number(domains)} de domaines`, other: `${format.number(domains)} domaines` })} avec les bureaux d’enregistrement demandée`,
  FileHomeChanged: ({ fileKind, store }) =>
    `Emplacement des fichiers modifié : ${vocabulary.fileKind[fileKind]} → ${store ?? "ce serveur"}`,
  FilesMoved: ({ fileKind, files }) =>
    `${plural(format.count(files), { one: `${format.number(files)} fichier déplacé`, many: `${format.number(files)} de fichiers déplacés`, other: `${format.number(files)} fichiers déplacés` })} : ${vocabulary.fileKind[fileKind]}`,
  SecretsResealed: ({ secrets }) =>
    `${plural(format.count(secrets), { one: `${format.number(secrets)} secret enregistré chiffré`, many: `${format.number(secrets)} de secrets enregistrés chiffrés`, other: `${format.number(secrets)} secrets enregistrés chiffrés` })} avec la nouvelle clé`,
  FileHeld: ({ name, scan }) =>
    scan._tag === "TooLarge"
      ? `Fichier ${name} bloqué par l’analyse antivirus, car trop volumineux pour elle`
      : scan.what === null
        ? `Fichier ${name} bloqué par l’analyse antivirus`
        : `Fichier ${name} bloqué par l’analyse antivirus : ${scan.what}`,
  FileReleased: ({ name }) => `Fichier bloqué ${name} autorisé`,
  BackupsPlanned: ({ isSealed, keepDays, where }) => {
    const kept = plural(format.count(keepDays), {
      one: `${format.number(keepDays)} jour`,
      many: `${format.number(keepDays)} de jours`,
      other: `${format.number(keepDays)} jours`,
    });
    return isSealed
      ? `Sauvegardes chiffrées vers ${where}, conservées ${kept}`
      : `Sauvegardes vers ${where} sans chiffrement, conservées ${kept}`;
  },
  BackupsStopped: () => "Sauvegardes désactivées",
  BackupsSealed: ({ recipient }) => `Chiffrement des sauvegardes pour la clé publique ${recipient}`,
  BackupSealProven: ({ recipient }) => `Confirmation de la clé privée correspondant à ${recipient}`,
  BackupsUnsealed: () => "Désactivation du chiffrement des sauvegardes",
  BackupKeyMade: () => "Création d’une nouvelle clé pour le serveur de sauvegarde",
  BackupMade: ({ name, size }) => `Création de la sauvegarde ${name} (${format.fileSize(size)})`,
  BackupTaken: ({ name }) => `Téléchargement de la sauvegarde ${name}`,
  ImportDone: ({ added, source }) =>
    `${plural(format.count(added), { one: `${format.number(added)} enregistrement repris`, many: `${format.number(added)} d’enregistrements repris`, other: `${format.number(added)} enregistrements repris` })} de ${source}`,
  WorkResumed: ({ madeAt }) => `Travail repris après la restauration de la sauvegarde du ${format.instant(madeAt)}`,
  EventReported: ({ address, name, text }) =>
    `${name}${text === "" ? "" : ` : ${text}`}${address === null ? "" : ` (${address})`}`,
  VersionChanged: ({ backup, from, to }) =>
    from === null
      ? `Extensions de wsctl ${to} mises à jour ; sauvegarde préalable : ${backup}`
      : `wsctl mis à jour de ${from} vers ${to} ; sauvegarde préalable : ${backup}`,
  NoteAdded: ({ sticky }) => (sticky ? "Ajout d’une note épinglée" : "Ajout d’une note"),
  NoteEdited: ({ sticky }) => (sticky ? "Modification d’une note épinglée" : "Modification d’une note"),
  NoteRemoved: () => "Suppression d’une note",
  AccountFileAdded: ({ shared, title }) =>
    shared ? `Partage du fichier « ${title} » avec le client` : `Ajout du fichier « ${title} »`,
  AccountFileChanged: ({ shared, title }) =>
    shared
      ? `Modification du fichier « ${title} », visible par le client`
      : `Modification du fichier « ${title} », visible par l’équipe seulement`,
  AccountFileRemoved: ({ title }) => `Suppression du fichier « ${title} »`,
  TicketFeeProposed: ({ amount, description, ticket }) =>
    `Proposition de « ${description} » pour ${format.money(amount)} dans la demande ${ticket}`,
  TicketFeeAccepted: ({ amount, description, ticket }) =>
    `Acceptation de « ${description} » pour ${format.money(amount)} dans la demande ${ticket}`,
  TicketFeeDeclined: ({ amount, description, ticket }) =>
    `Refus de « ${description} » pour ${format.money(amount)} dans la demande ${ticket}`,
  TicketFeeWithdrawn: ({ amount, description, ticket }) =>
    `Retrait de « ${description} » pour ${format.money(amount)} dans la demande ${ticket}`,
  ProjectAgreed: ({ amount, project }) => `Accord sur ${format.money(amount)} pour le projet « ${project} »`,
  ProjectPriceBilled: ({ amount, project }) => `Facturation du projet « ${project} » pour ${format.money(amount)}`,
  TicketBilled: ({ amount, description, ticket }) =>
    `Facturation de ${format.money(amount)} pour « ${description} » dans la demande ${ticket}`,
  TicketOrdered: ({ order, ticket }) => `Commande ${order} passée depuis la demande ${ticket}`,
});

export const serverFields: Messages["serverFields"] = {
  firstPrefix: "Préfixe du premier serveur de noms",
  secondPrefix: "Préfixe du second serveur de noms",
  prefixHint: "Uniquement pour des serveurs de noms hébergés sur ce serveur : ns1 → ns1.example.com",
};

export const installation: Messages["installation"] = {
  full: "Accès complet",
  support: "Assistance",
  billing: "Facturation",
  onHold: "En suspens",
  inProgress: "En cours",
  notSetUp: "wsctl n’est pas encore configuré ; le lien pour le faire figure dans la sortie du serveur",
};

export const event: Messages["event"] = {
  customer: "Client",
  subject: "Objet",
  department: "Département",
  assignee: "Responsable",
  products: (count) => plural(count, { one: "Produit", many: "Produits", other: "Produits" }),
  domain: "Nom de domaine",
  total: "Total",
  status: "État",
  open: "Ouvrir dans wsctl",
};

export const objection: Messages["objection"] = {
  fact: (name, value) => `${name} : ${value}`,
  subject: (number) => `Correction de la facture ${number}`,
  kind: "Type",
  expected: "Montant attendu",
};

export const handWork: Messages["handWork"] = {
  note: "Sans panneau ; rien n’a été modifié sur un serveur",
};
