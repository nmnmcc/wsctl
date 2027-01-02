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

const plural = pluralOf("de");
const years = (n: Count) => plural(n, { one: `${n.text} Jahr`, other: `${n.text} Jahre` });

export const device: Messages["device"] = ({ browser, system }) =>
  browser === null || system === null ? (browser ?? system ?? "Unbekanntes Gerät") : `${browser} unter ${system}`;

export const byProgram: Messages["byProgram"] = (name, key) => `${name}, API-Schlüssel „${key}“`;

export const invoice: Messages["invoice"] = {
  payment: (number, company, count) =>
    plural(count, { one: `Rechnung ${number} – ${company}`, other: `Rechnungen ${number} – ${company}` }),
  keeping: (company) => `Zahlungsmittel für ${company}`,
  onward: "Weiter zum Zahlungsanbieter",
  named: (name, domain) => `${name} – ${domain}`,
  during: (what, period) => `${what} (${period})`,
  worked: (what, hours, rate) => `${what} (${hours} Std. zu ${rate})`,
  done: (day, what) => `${day}: ${what}`,
  projectTask: (project, task) => `${project}: ${task}`,
  option: (name, choice) => `${name}: ${choice}`,
  setupFee: (name) => `${name} – Einrichtungsgebühr`,
  unused: (name) => `${name}, ungenutzte Tage`,
  promotion: (code, name) => `Aktion ${code} – ${name}`,
  bundle: (bundle, name) => `${bundle} – ${name}`,
  adjustment: (reason, name) => `${reason} – ${name}`,
  registration: (domain, n) => `Registrierung von ${domain} für ${years(n)}`,
  transfer: (domain, n) => `Transfer von ${domain}, verlängert um ${years(n)}`,
  renewal: (domain, n) => `Verlängerung von ${domain} um ${years(n)}`,
  includedWith: (name) => `Enthalten in ${name}`,
  forYears: {
    register: (n) => `Registrierung, ${years(n)}`,
    transfer: (n) => `Transfer, verlängert um ${years(n)}`,
  },
  change: (from, to) => `Wechsel von ${from} zu ${to}`,
  changedOptions: (name) => `Geänderte Optionen von ${name}`,
  priceThen: (price) => `Preis danach: ${price}`,
  serviceGoesOn: (name) => `Verlängerung: ${name}`,
  domainGoesOn: "Verlängerung",
  usage: (metric, what) => `${metric}: ${what}`,
  used: {
    average: (used, included) =>
      `Im Durchschnitt der Tage: ${used}${included === null ? "" : `, enthalten: ${included}`}`,
    sum: (used, included) => `Verbraucht: ${used}${included === null ? "" : `, enthalten: ${included}`}`,
  },
  charged: (quantity, price, part, amount) =>
    `${quantity} × ${price}${part === null ? "" : ` × ${part} des Monats`} = ${amount}`,
  quote: (number, subject) => `Angebot ${number}: ${subject}`,
  deposit: (share, what) => `Anzahlung (${share}): ${what}`,
  rest: (share, what) => `Restbetrag (${share}): ${what}`,
  lateFee: "Mahngebühr",
  late: {
    grace: (domain) => `Gebühr für die verspätete Verlängerung von ${domain}`,
    redemption: (domain) => `Gebühr für die Wiederherstellung von ${domain}`,
  },
  funds: "Kontoguthaben",
  refunded: "Zahlung erstattet",
  withdrawn: "Rechnung storniert",
  replaced: "Durch eine andere Rechnung ersetzt",
  taxIdConfirmed: "USt-IdNr. bestätigt, Steuerschuldnerschaft des Leistungsempfängers",
  paidLate: "Zahlung überfällig",
  neverPaid: "Nicht bezahlt",
  waived: "Restbetrag erlassen",
  serviceEnds: "Dienst wird nicht fortgesetzt",
  handedOver: "An ein anderes Kundenkonto übertragen",
  paused: "Während einer Sperre nicht berechnet",
  notRenewed: "Domain wird nicht verlängert",
  extraEnds: "Zusatzleistung der Domain beendet",
  changeWithdrawn: "Änderung zurückgenommen",
  orderWithdrawn: "Bestellung storniert",
  contractWithdrawn: "Widerruf des Vertrags",
};

export const suspension: Messages["suspension"] = {
  Overdue: () => "Zahlung überfällig",
  WithParent: () => "Zugehöriger Dienst gesperrt",
  Limit: () => "Verbrauchsgrenze dieses Monats erreicht",
  Staff: ({ note }) => (note === "" ? "Entscheidung des Teams" : note),
};

export const credit: Messages["credit"] = () => ({
  Applied: ({ invoice: number }) => `Verrechnet mit Rechnung ${number}`,
  Overpaid: ({ invoice: number }) => `Überzahlung der Rechnung ${number}`,
  FundsAdded: ({ invoice: number }) => `Aufgeladen mit Rechnung ${number}`,
  Received: ({ payment }) => `Zahlung ${payment}`,
  PaidOut: ({ payment }) => `Auszahlung ${payment}`,
  InvoiceCancelled: ({ invoice: number }) => `Rückbuchung aus stornierter Rechnung ${number}`,
  InvoiceReduced: ({ invoice: number }) => `Rückbuchung aus verringerter Rechnung ${number}`,
  PaymentCredited: ({ payment }) => `Gutschrift der Zahlung ${payment}`,
  OrderWithdrawn: ({ order }) => `Zahlung für stornierte Bestellung ${order}`,
  RefundTaken: ({ refund }) => `Ausgezahlt mit Erstattung ${refund}`,
  PaymentStruck: ({ payment }) => `Zahlung ${payment} ausgebucht`,
  WrittenOff: ({ refund }) => `Ausgebucht: Erstattung ${refund} enthielt bereits verbrauchtes Guthaben`,
  Commission: () => "Partnerprovision",
  PayoutRequested: () => "Zur Auszahlung auf ein Bankkonto",
  PayoutReturned: () => "Auszahlung nicht erfolgt",
  Imported: () => "Aus dem früheren System übernommen",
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
    ? `${deed}: ${Array.join(
        Array.map(changes, (change) => `${nameOf(change)}${wasAndIs(said, change)}`),
        "; ",
      )}`
    : deed;

export const records: Messages["records"] = {
  admin: "Administrationskonto",
  affiliate: "Partnerkonto",
  announcement: "Ankündigung",
  apiKey: "API-Schlüssel",
  accountKey: "API-Schlüssel des Kontos",
  article: "Artikel",
  block: "Sperrregel",
  trustedNetwork: "freigegebenes Netz",
  ipRange: "IP-Bereich",
  identity_provider: "Anmeldedienst",
  botProtection: "Bot-Schutz",
  application: "Anwendung",
  accessPoint: "Peppol-Zugangspunkt",
  rateSource: "Quelle für Wechselkurse",
  relay: "Versanddienst für E-Mails",
  assessor: "Dienst zur Betrugsprüfung",
  captcha: "Captcha-Dienst",
  secondStep: "Dienst für den zweiten Schritt",
  bookkeeper: "Buchhaltungsprogramm",
  connector: "Anbindung",
  decider: "Regelwerk",
  taxService: "Steuerdienst",
  invoiceSystem: "nationales Rechnungssystem",
  mailingList: "Newsletter-Programm",
  exporter: "Format für Buchhaltungsdateien",
  certificateSupplier: "Zertifikatsanbieter",
  authority: "Steuerbehörde",
  staffNote: "Notiz",
  calendarEvent: "Termin",
  campaign: "Kampagne",
  conditionSet: "gespeicherte Bedingungen",
  cannedReply: "Textbaustein",
  category: "Kategorie",
  contact: "Kontakt",
  currency: "Währung",
  customer: "Kundenkonto",
  customerGroup: "Kundengruppe",
  ownPage: "Seite",
  department: "Abteilung",
  dispatch: "regelmäßiger Versand",
  deliveryServer: "SFTP-Server für Berichte",
  domain: "Domain",
  followUp: "Folgemail",
  extensionCategory: "Kategorie von Endungen",
  field: "Zusatzfeld",
  download: "Datei zum Herunterladen",
  export: "Export",
  gateway: "Zahlungsanbieter",
  hook: "Benachrichtigung",
  mailAccount: "E-Mail-Konto",
  mailFilter: "E-Mail-Filter",
  networkIssue: "Netzwerkmeldung",
  optionGroup: "Optionsgruppe",
  order: "Bestellung",
  plugin: "Erweiterung",
  picture: "Bild",
  product: "Produkt",
  productGroup: "Produktgruppe",
  projectStatus: "Status für Projekte",
  promotion: "Aktion",
  quote: "Angebot",
  registrar: "Registrar",
  role: "Rolle",
  savedView: "Ansicht",
  server: "Server",
  serverGroup: "Servergruppe",
  service: "Dienst",
  store: "Dateispeicher",
  settings: "Einstellungen",
  taskList: "Aufgabenliste",
  taxRule: "Steuerregel",
  taxClass: "Steuerklasse",
  taxReturn: "Steuererklärung",
  template: "E-Mail-Vorlage",
  ticketRule: "Regel für Anfragen",
  ticketStatus: "Status für Anfragen",
  tld: "Domainendung",
  trackingLink: "Tracking-Link",
  formerAddress: "alter Link",
  bundle: "Bundle",
  user: "Person",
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
  return from === null ? name : `${name}, über ${host(from)}`;
};

/** What somebody has mails about that concerns how they sign in. */
const noticed = ({ list }: Format, notices: ReadonlyArray<SignInNotice>): string =>
  Array.isReadonlyArrayEmpty(notices) ? "keine" : list(Array.map(notices, (notice) => vocabulary.signInNotice[notice]));

const allowed = (format: Format, permissions: ReadonlyArray<ContactPermission>) =>
  format.list(Array.map(permissions, (each) => vocabulary.contactPermission[each]));

/** The same for the key of an administrator and that of an account. */
const keyReplaced = ({ day }: Format, what: string, { name, until }: KeyReplaced): string =>
  `${what} ${name} ersetzt; der bisherige gilt bis ${day(until)}`;

export const activity: Messages["activity"] = (format, inWords) => ({
  DraftCreated: ({ total }) => `Rechnungsentwurf über ${format.money(total)} angelegt`,
  DraftDeleted: ({ total }) => `Rechnungsentwurf über ${format.money(total)} gelöscht`,
  DraftEdited: () => "Rechnungsentwurf bearbeitet",
  DraftCancelled: () => "Rechnungsentwurf storniert",
  InvoiceCreated: ({ invoice: number, total }) => `Rechnung ${number} über ${format.money(total)} erstellt`,
  InvoiceIssued: ({ invoice: number }) => `Rechnung ${number} ausgestellt`,
  InvoiceOpened: ({ invoice: number }) => `Rechnung ${number} geöffnet`,
  InvoiceEdited: ({ invoice: number }) => `Rechnung ${number} bearbeitet`,
  InvoiceReduced: ({ invoice: number }) => `Posten aus Rechnung ${number} entfernt`,
  InvoiceCancelled: ({ invoice: number }) => `Rechnung ${number} storniert`,
  InvoicePaid: ({ invoice: number }) => `Rechnung ${number} bezahlt`,
  LateFeeAdded: ({ invoice: number, fee }) => `Mahngebühr von ${format.money(fee)} zu Rechnung ${number} hinzugefügt`,
  InvoiceDeferred: ({ invoice: number, due }) =>
    `Zahlungsfrist von Rechnung ${number} bis ${format.day(due)} verlängert`,
  InvoiceResent: ({ invoice: number }) => `Rechnung ${number} erneut gesendet`,
  InvoiceWayChosen: ({ invoice: number, gateway }) =>
    gateway === ""
      ? `Zahlungsanbieter der Rechnung ${number} entfernt`
      : `Zahlungsanbieter der Rechnung ${number} gesetzt: ${gateway}`,
  GatewayReplaced: ({ former, gateway }) =>
    gateway === ""
      ? `Zahlungsanbieter ${former} aufgegeben, ohne Ersatz`
      : `Zahlungsanbieter ${former} durch ${gateway} ersetzt`,
  InvoiceReplaced: ({ invoice: number, by }) => `Rechnung ${number} durch ${by} ersetzt`,
  InvoiceHeld: ({ invoice: number, hold }) => `Rechnung ${number} zurückgestellt: ${vocabulary.hold[hold]}`,
  ChargeOrdered: ({ invoice: number }) => `Einzug der Rechnung ${number} angestoßen`,
  SuspensionOrdered: ({ invoice: number }) => `Dienste der Rechnung ${number} gesperrt`,
  InvoiceReleased: ({ invoice: number }) => `Zurückstellung der Rechnung ${number} aufgehoben`,
  InvoiceReopened: ({ invoice: number }) => `Rechnung ${number} wieder offen`,
  CreditNoteIssued: ({ invoice: number, note, total }) =>
    `Rechnungskorrektur ${note} über ${format.money(total)} zu Rechnung ${number} ausgestellt`,
  DebitNoteIssued: ({ invoice: number, note, total }) =>
    `Nachbelastung ${note} über ${format.money(total)} zu Rechnung ${number} ausgestellt`,
  PaymentStruck: ({ invoice: number, amount, reference }) =>
    `Zahlung ${reference} über ${format.money(amount)} für Rechnung ${number} ausgebucht`,
  NumberAdvanced: ({ document, number }) => `Nächste Nummer gesetzt: ${vocabulary.documentKind[document]} ${number}`,
  PaymentReceived: ({ invoice: number, amount, gateway, reference }) =>
    `${format.money(amount)} für Rechnung ${number} erhalten (${gateway}, ${reference})`,
  CreditUsed: ({ invoice: number, amount }) => `${format.money(amount)} von Rechnung ${number} mit Guthaben bezahlt`,
  PaymentRefunded: ({ invoice: number, amount, reference }) =>
    `${format.money(amount)} der Zahlung ${reference} für Rechnung ${number} erstattet`,
  PaymentCredited: ({ invoice: number, amount, reference }) =>
    `${format.money(amount)} der Zahlung ${reference} für Rechnung ${number} in Guthaben umgewandelt`,
  PaymentBegun: ({ invoice: number, gateway, amount }) =>
    `Zahlung von ${format.money(amount)} für Rechnung ${number} begonnen (${gateway})`,
  PaymentFailed: ({ invoice: number, gateway, reason }) =>
    `Zahlung der Rechnung ${number} fehlgeschlagen (${gateway}): ${reason}`,
  ChargeFailed: ({ invoice: number, gateway, method, amount, reason }) =>
    `Einzug von ${format.money(amount)} für Rechnung ${number} fehlgeschlagen (${gateway}${method === "" ? "" : `, ${method}`}): ${reason}`,
  RefundFailed: ({ gateway, payment, refund, reason }) =>
    `Erstattung ${refund} der Zahlung ${payment} fehlgeschlagen (${gateway}): ${reason}`,
  MoneyReceived: ({ amount, gateway, reference }) =>
    `${format.money(amount)} ohne Rechnung erhalten (${gateway}, ${reference})`,
  MoneyPaidOut: ({ amount, gateway, reference }) => `${format.money(amount)} ausgezahlt (${gateway}, ${reference})`,
  MoneyReturned: ({ amount, reference }) => `${format.money(amount)} der Zahlung ${reference} ohne Rechnung erstattet`,
  MoneyStruck: ({ amount, reference }) => `${format.money(amount)} des Zahlungsvorgangs ${reference} ausgebucht`,
  TransactionEdited: ({ reference }) => `Zahlungsvorgang ${reference} bearbeitet`,
  BankStatementRead: ({ account, count }) =>
    plural(format.count(count), {
      one: `Kontoauszug der Bank für ${account} eingelesen: ${format.number(count)} neuer Zahlungseingang`,
      other: `Kontoauszug der Bank für ${account} eingelesen: ${format.number(count)} neue Zahlungseingänge`,
    }),
  BankEntriesIgnored: ({ count }) =>
    plural(format.count(count), {
      one: `${format.number(count)} Zahlungseingang der Bank ignoriert`,
      other: `${format.number(count)} Zahlungseingänge der Bank ignoriert`,
    }),
  BankEntriesReopened: ({ count }) =>
    plural(format.count(count), {
      one: `${format.number(count)} Zahlungseingang der Bank wieder geöffnet`,
      other: `${format.number(count)} Zahlungseingänge der Bank wieder geöffnet`,
    }),
  DebitFileMade: ({ amount, count, name }) =>
    plural(format.count(count), {
      one: `Lastschriftdatei ${name} erstellt: ${format.number(count)} Lastschrift, ${format.money(amount)}`,
      other: `Lastschriftdatei ${name} erstellt: ${format.number(count)} Lastschriften, ${format.money(amount)}`,
    }),
  DebitFileHandedIn: ({ name }) => `Lastschriftdatei ${name} bei der Bank eingereicht`,
  DebitFileWithdrawn: ({ name }) => `Lastschriftdatei ${name} verworfen`,
  InvoicesGathered: ({ amount, invoices }) =>
    `${format.list(invoices)} für eine Zahlung über ${format.money(amount)} zusammengestellt`,
  PaymentLinkMade: ({ amount, invoices, recipient, until }) =>
    recipient === null
      ? `Zahlungslink für ${format.list(invoices)} erstellt: ${format.money(amount)}, gültig bis ${format.day(until)}`
      : `Zahlungslink für ${format.list(invoices)} an ${recipient} gesendet: ${format.money(amount)}, gültig bis ${format.day(until)}`,
  PaymentLinkWithdrawn: ({ invoices, recipient }) =>
    recipient === null
      ? `Zahlungslink für ${format.list(invoices)} zurückgezogen`
      : `Zahlungslink für ${format.list(invoices)} an ${recipient} zurückgezogen`,
  MethodLinkSent: ({ recipient, until }) =>
    `Link für ein Zahlungsmittel an ${recipient} gesendet, gültig bis ${format.day(until)}`,
  MethodLinkWithdrawn: ({ recipient }) => `Link für ein Zahlungsmittel an ${recipient} zurückgezogen`,
  PaymentReminded: ({ amount, invoices }) => `An ${format.list(invoices)} erinnert: ${format.money(amount)} offen`,
  PaymentMissing: ({ invoice: number }) => `Erwartete Zahlung für Rechnung ${number} nicht eingetroffen`,
  CreditAdjusted: ({ amount, note }) => `Guthaben um ${format.money(amount)} geändert: ${note}`,
  StatementSent: ({ span }) => `Kontoauszug für ${format.span(span)} gesendet`,
  StatementSendingChosen: ({ every }) =>
    every === null
      ? "Kontoauszüge werden nicht mehr versandt"
      : every === "monthly"
        ? "Kontoauszüge werden jeden Monat versandt"
        : "Kontoauszüge werden jedes Quartal versandt",
  CustomerDataExported: ({ parts }) =>
    `Kontodaten exportiert: ${format.list(Array.map(parts, (part) => vocabulary.dataPart[part]))}`,
  CustomerDataSent: ({ parts, until }) =>
    `Kopie der Daten bis ${format.day(until)} freigegeben: ${format.list(Array.map(parts, (part) => vocabulary.dataPart[part]))}`,
  PayMethodKept: ({ label }) => `Zahlungsmittel ${label} gespeichert`,
  PayMethodsArranged: ({ methods }) => `Zahlungsmittel werden in dieser Reihenfolge belastet: ${format.list(methods)}`,
  ChargingChosen: () => "Automatische Abbuchung von Rechnungen geändert",
  PayMethodRemoved: ({ label }) => `Zahlungsmittel ${label} gelöscht`,
  PayMethodChanged: ({ label }) => `Zahlungsmittel ${label} geändert`,
  PayMethodLapsed: ({ label }) => `Zahlungsmittel ${label} gelöscht: nicht mehr belastbar`,
  DisputeOpened: ({ reference, payment, amount }) =>
    `${format.money(amount)} der Zahlung ${payment} vom Kundenkonto angefochten (${reference})`,
  DisputeChanged: ({ reference, state }) => `Zahlungsanfechtung ${reference}: ${vocabulary.disputeState[state]}`,
  DeliveryChanged: ({ correction, invoice: number, state }) =>
    correction === null
      ? `Rechnung ${number} über Peppol: ${vocabulary.deliveryState[state]}`
      : `${vocabulary.documentKind[correction.kind]} ${correction.number} zu Rechnung ${number} über Peppol: ${vocabulary.deliveryState[state]}`,
  DocumentSubmitted: ({ correction, invoice: number, program }) =>
    correction === null
      ? `Rechnung ${number} in ${program} erfasst`
      : `${vocabulary.documentKind[correction.kind]} ${correction.number} zu Rechnung ${number} in ${program} erfasst`,
  PaymentSubmitted: ({ amount, invoice: number, program, reference }) =>
    `Zahlung ${reference} für Rechnung ${number} in ${program} erfasst: ${format.money(amount)}`,
  DocumentCleared: ({ correction, invoice: number, state, system }) =>
    correction === null
      ? `Rechnung ${number} bei ${system}: ${vocabulary.clearanceState[state]}`
      : `${vocabulary.documentKind[correction.kind]} ${correction.number} zu Rechnung ${number} bei ${system}: ${vocabulary.clearanceState[state]}`,
  SupplierInvoiceReceived: ({ kind, number, source, supplier, total }) =>
    `Von ${supplier} über ${source} erhalten: ${vocabulary.documentKind[kind]} ${number}, ${format.money(total)}`,
  SupplierInvoiceForwarded: ({ kind, number, supplier, to }) =>
    `An ${to} weitergeleitet: ${vocabulary.documentKind[kind]} ${number} von ${supplier}`,
  EarlierDocumentsSubmitted: ({ count, program, since }) =>
    plural(format.count(count), {
      one: `${format.number(count)} Dokument ab ${format.day(since)} an ${program} übergeben`,
      other: `${format.number(count)} Dokumente ab ${format.day(since)} an ${program} übergeben`,
    }),
  DisputeAnswered: ({ reference, isSubmitted }) =>
    isSubmitted
      ? `Nachweise zur Zahlungsanfechtung ${reference} eingereicht`
      : `Nachweise zur Zahlungsanfechtung ${reference} verfasst`,
  DisputeAccepted: ({ reference }) => `Zahlungsanfechtung ${reference} anerkannt`,
  OrderPlaced: ({ order }) => `Bestellung ${order} aufgegeben`,
  OrderAccepted: ({ order }) => `Bestellung ${order} angenommen`,
  OrderAssessed: ({ order, score, isHeld }) =>
    isHeld
      ? `Bestellung ${order} auf Betrug geprüft: ${format.number(score)} von 100, wartet auf das Team`
      : `Bestellung ${order} auf Betrug geprüft: ${format.number(score)} von 100, unauffällig`,
  OrderHeld: ({ order }) => `Bestellung ${order} wartet nach den Regeln für auffällige Bestellungen auf das Team`,
  OrderCancelled: ({ cause, order }) =>
    cause === undefined
      ? `Bestellung ${order} storniert`
      : `Bestellung ${order} storniert: ${vocabulary.refusalReason[cause]}`,
  OrderMarkedFraud: ({ order }) => `Bestellung ${order} als Betrug markiert`,
  OrderReopened: ({ order }) => `Bestellung ${order} auf „Ausstehend“ zurückgesetzt`,
  OrderNoted: ({ order }) => `Anmerkungen zur Bestellung ${order} geändert`,
  OrderLabelled: ({ order, label }) =>
    label === null ? `Label der Bestellung ${order} entfernt` : `Bestellung ${order} mit dem Label „${label}“ versehen`,
  OrderLabelsSaved: ({ labels }) =>
    Array.isReadonlyArrayEmpty(labels)
      ? "Alle Labels für Bestellungen gelöscht"
      : `Labels für Bestellungen geändert: ${format.list(labels)}`,
  OrderReferred: ({ order, affiliate }) => `Bestellung ${order} dem Partnerkonto „${affiliate}“ zugeordnet`,
  OrderNotReferred: ({ order }) => `Partnerkonto von Bestellung ${order} entfernt`,
  OrderCredited: ({ invoice: number, order, amount }) =>
    `${format.money(amount)} der Rechnung ${number} in Guthaben umgewandelt: Bestellung ${order} storniert`,
  OrderBegun: ({ order }) => `Bestellung ${order} nach der Widerrufsfrist begonnen`,
  BeginningAsked: ({ order }) => `Beginn der Bestellung ${order} vor Ablauf der Widerrufsfrist verlangt`,
  ContractWithdrawn: ({ amount, order }) =>
    `Vertrag der Bestellung ${order} widerrufen; ${format.money(amount)} zu erstatten`,
  ServiceEdited: ({ changes, service }) =>
    different(inWords, `Dienst ${service} bearbeitet`, ({ field }) => vocabulary.serviceField[field], changes),
  ServicePasswordShown: ({ service }) => `Passwort des Dienstes ${service} angezeigt`,
  ConsoleOpened: ({ service }) => `Konsole von ${service} geöffnet`,
  DeedDone: ({ deed, service }) => `${inWords(deed)}: ${service}`,
  PluginDeedDone: ({ deed, page }) => `„${inWords(deed)}“ unter „${inWords(page)}“ ausgeführt`,
  ServiceFieldPasswordShown: ({ field, service }) => `Passwort unter „${field}“ von Dienst ${service} angezeigt`,
  MailboxMade: ({ service, address }) => `Postfach ${address} für Dienst ${service} angelegt`,
  MailboxChanged: ({ service, address }) => `Postfach ${address} von Dienst ${service} geändert`,
  MailboxRemoved: ({ service, address }) => `Postfach ${address} von Dienst ${service} gelöscht`,
  SiteForwardsChanged: ({ service }) => `Weiterleitungen von Dienst ${service} geändert`,
  CertificateOrdered: ({ names, service }) => `Zertifikat für ${format.list(names)} beantragt: ${service}`,
  CertificateIssued: ({ names, service }) => `Zertifikat für ${format.list(names)} ausgestellt: ${service}`,
  CertificateInstalled: ({ names, service }) => `Zertifikat für ${format.list(names)} installiert: ${service}`,
  CertificateRefused: ({ names, service }) => `Zertifikat für ${format.list(names)} nicht ausgestellt: ${service}`,
  CertificateGivenUp: ({ names, service }) => `Zertifikat für ${format.list(names)} zurückgezogen: ${service}`,
  CertificateKeyShown: ({ names, service }) =>
    `Schlüssel des Zertifikats für ${format.list(names)} angesehen: ${service}`,
  SiteBackupOrdered: ({ service }) => `Sicherung von Dienst ${service} angefordert`,
  SiteBackupFailed: ({ service }) => `Sicherung von Dienst ${service} fehlgeschlagen`,
  SiteRestoreOrdered: ({ madeAt, service }) =>
    `Wiederherstellung von Dienst ${service} aus der Sicherung vom ${format.moment(madeAt)} angefordert`,
  SiteThingMade: ({ name, service, tool }) => `${vocabulary.siteTool[tool]} ${name} für Dienst ${service} angelegt`,
  SiteThingChanged: ({ name, service, tool }) => `${vocabulary.siteTool[tool]} ${name} von Dienst ${service} geändert`,
  SiteThingRemoved: ({ name, service, tool }) => `${vocabulary.siteTool[tool]} ${name} von Dienst ${service} gelöscht`,
  SiteThingEntered: ({ name, service, tool }) =>
    `Bei ${vocabulary.siteTool[tool]} ${name} von Dienst ${service} angemeldet`,
  SshKeyAdded: ({ fingerprint, name, service }) =>
    `SSH-Schlüssel ${name} (${fingerprint}) zu Dienst ${service} hinzugefügt`,
  SshKeyRemoved: ({ fingerprint, name, service }) =>
    `SSH-Schlüssel ${name} (${fingerprint}) von Dienst ${service} gelöscht`,
  SiteBackupDownloaded: ({ file, service }) => `${file} von Dienst ${service} heruntergeladen`,
  SiteBackupRemoved: ({ madeAt, service }) => `Sicherung von Dienst ${service} vom ${format.moment(madeAt)} gelöscht`,
  SiteRestored: ({ madeAt, service }) =>
    `Dienst ${service} aus der Sicherung vom ${format.moment(madeAt)} wiederhergestellt`,
  SiteRestoreFailed: ({ madeAt, service }) =>
    `Wiederherstellung von Dienst ${service} aus der Sicherung vom ${format.moment(madeAt)} fehlgeschlagen`,
  RelocationOrdered: ({ from, service, startsAt, to }) =>
    `Umzug des Dienstes ${service} von ${from} zu ${to} für ${format.instant(startsAt)} angeordnet`,
  ServiceRelocated: ({ from, service, to }) => `Dienst ${service} von ${from} zu ${to} umgezogen`,
  RelocationFailed: ({ from, service, to }) => `Dienst ${service} nicht von ${from} zu ${to} umgezogen`,
  RelocationCancelled: ({ from, service, to }) => `Umzug des Dienstes ${service} von ${from} zu ${to} abgebrochen`,
  FormerAccountDeleted: ({ server, service }) => `Früheres Konto des Dienstes ${service} auf ${server} gelöscht`,
  UnmatchedMailChanged: ({ service }) => `Umgang mit E-Mails an unbekannte Adressen von Dienst ${service} geändert`,
  SiteRedirectsChanged: ({ service }) => `Webweiterleitungen von Dienst ${service} geändert`,
  IpAddressGiven: ({ ip, service }) => `IP-Adresse ${ip} an Dienst ${service} vergeben`,
  IpAddressReturned: ({ ip, service }) => `IP-Adresse ${ip} von Dienst ${service} zurückgenommen`,
  ConnectionsSwitched: ({ connection, isOpen, service }) =>
    `Für Service ${service} ${isOpen ? "zugelassen" : "gesperrt"}: ${vocabulary.machineConnection[connection]}`,
  AddressNamed: ({ address, name, service }) =>
    name === null
      ? `Reverse DNS von ${address} von Dienst ${service} zurückgesetzt`
      : `Reverse DNS von ${address} von Dienst ${service} auf ${name} gesetzt`,
  ServiceSetUp: ({ service }) => `Dienst ${service} eingerichtet`,
  ServiceSuspended: ({ service }) => `Dienst ${service} gesperrt`,
  ServiceUnsuspended: ({ service }) => `Dienst ${service} entsperrt`,
  ServiceTerminated: ({ service }) => `Dienst ${service} gelöscht`,
  ServiceChanged: ({ service }) => `Tarif des Dienstes ${service} im Panel geändert`,
  ServicePasswordChanged: ({ service }) => `Passwort des Dienstes ${service} geändert`,
  PanelEntered: ({ service }) => `Im Panel des Dienstes ${service} angemeldet`,
  ServiceUserChanged: ({ service }) => `Dienst ${service} im Panel dem neuen Benutzer übergeben`,
  MachineStarted: ({ service }) => `Maschine des Dienstes ${service} gestartet`,
  MachineShutDown: ({ service }) => `Maschine des Dienstes ${service} heruntergefahren`,
  MachineRestarted: ({ service }) => `Maschine des Dienstes ${service} neu gestartet`,
  MachineReinstalled: ({ service }) => `Maschine des Dienstes ${service} neu installiert`,
  ForwardConsentAsked: ({ to }) => `${to} um Zustimmung zur E-Mail-Weiterleitung gebeten`,
  ForwardConsentGiven: ({ by }) => `${by} hat der E-Mail-Weiterleitung zugestimmt`,
  ForwardConsentDeclined: ({ by }) => `${by} hat die E-Mail-Weiterleitung abgelehnt`,
  LicenseReleased: ({ service }) => `Lizenz des Dienstes ${service} von ihrem Ort gelöst`,
  LicenseKeyReplaced: ({ service }) => `Lizenzschlüssel des Dienstes ${service} ersetzt`,
  PassGiven: ({ service, to, until }) =>
    `Link zur Verwaltungsoberfläche von ${service} an ${to} gesendet, gültig bis ${format.moment(until)}`,
  PassWithdrawn: ({ service, to }) => `Zugang von ${to} zur Verwaltungsoberfläche von ${service} beendet`,
  PassUsed: ({ by, service }) => `Mit dem Link für ${by} in der Verwaltungsoberfläche von ${service} angemeldet`,
  CancellationRequested: ({ endsOn, service }) => `Ende des Dienstes ${service} auf ${format.day(endsOn)} festgelegt`,
  CancellationDismissed: ({ service }) => `Kündigung des Dienstes ${service} zurückgenommen`,
  UsageLimitSet: ({ limit, service }) =>
    limit === null
      ? `Verbrauchsgrenze des Dienstes ${service} aufgehoben`
      : `Verbrauch des Dienstes ${service} auf ${format.money(limit)} im Monat begrenzt`,
  UsageReported: ({ service }) => `Verbrauch des Dienstes ${service} gemeldet`,
  DueDayMoved: ({ service, due }) =>
    `Dienst ${service} bis zur neuen Fälligkeit am ${format.day(due)} in Rechnung gestellt`,
  UpgradeApplied: ({ service }) => `Tarif des Dienstes ${service} geändert`,
  ChangePlanned: ({ service, startsOn }) =>
    `Anderen Tarif für den Dienst ${service} ab dem ${format.day(startsOn)} vorgesehen`,
  ChangeWithdrawn: ({ service }) => `Änderung des Dienstes ${service} zurückgenommen`,
  ServiceTakenOver: ({ service }) => `Dienst ${service} von seinem Server übernommen`,
  ServiceLost: ({ service }) => `Dienst ${service} beendet: kein Konto auf seinem Server`,
  UnenteredHidden: ({ names }) => `${format.list(names)} beim Eintragen ausgeblendet`,
  UnenteredShown: ({ names }) => `${format.list(names)} beim Eintragen wieder eingeblendet`,
  ServiceCorrected: ({ service }) => `Dienst ${service} an seinen Server angeglichen`,
  ServiceEntered: ({ service }) => `Dienst ${service} von Hand eingetragen`,
  ServiceHandedOver: ({ service, from, to }) => `Dienst ${service} von ${from} auf ${to} übertragen`,
  PricesChanged: ({ of, count, day }) =>
    of === "Services"
      ? plural(format.count(count), {
          one: `Neuen Preis für ${format.number(count)} Dienst ab ${format.day(day)} geplant`,
          other: `Neue Preise für ${format.number(count)} Dienste ab ${format.day(day)} geplant`,
        })
      : plural(format.count(count), {
          one: `Neuen Preis für ${format.number(count)} Domain ab ${format.day(day)} geplant`,
          other: `Neue Preise für ${format.number(count)} Domains ab ${format.day(day)} geplant`,
        }),
  PriceChangeWithdrawn: ({ of, count, day }) =>
    of === "Services"
      ? plural(format.count(count), {
          one: `Neuen Preis für ${format.number(count)} Dienst ab ${format.day(day)} zurückgezogen`,
          other: `Neue Preise für ${format.number(count)} Dienste ab ${format.day(day)} zurückgezogen`,
        })
      : plural(format.count(count), {
          one: `Neuen Preis für ${format.number(count)} Domain ab ${format.day(day)} zurückgezogen`,
          other: `Neue Preise für ${format.number(count)} Domains ab ${format.day(day)} zurückgezogen`,
        }),
  DomainEdited: ({ changes, domain }) =>
    different(
      inWords,
      `Domain ${format.host(domain)} bearbeitet`,
      ({ field }) => vocabulary.domainField[field],
      changes,
    ),
  TransferPrepared: ({ domain }) => `Transfercode von ${format.host(domain)} eingetragen`,
  DomainEntered: ({ domain }) => `Domain ${format.host(domain)} von Hand eingetragen`,
  DomainHandedOver: ({ domain, from, to }) => `Domain ${format.host(domain)} von ${from} auf ${to} übertragen`,
  DomainRenewedByOther: ({ domain, until }) =>
    `Domain ${format.host(domain)} bis ${format.day(until)} verlängert, bezahlt von jemand anderem`,
  DomainOffered: ({ domain, to, until }) => `Domain ${format.host(domain)} bis ${format.day(until)} ${to} angeboten`,
  DomainOfferWithdrawn: ({ domain, to }) => `Angebot der Domain ${format.host(domain)} an ${to} zurückgenommen`,
  DomainOfferDeclined: ({ domain, to }) => `Übernahme der Domain ${format.host(domain)} abgelehnt: ${to}`,
  RegistrantSettled: ({ domain, isAgreed }) =>
    isAgreed
      ? `Wechsel von Domaininhaber/‑in der Domain ${format.host(domain)} abgeschlossen`
      : `Bisherige Inhaberdaten der Domain ${format.host(domain)} mangels Zustimmung beibehalten`,
  DomainDifferenceSettled: ({ difference, domain, side }) => {
    const { found, recorded } = sidesOf(difference, { format, messages: { vocabulary } });
    const named = vocabulary.domainFact[difference._tag];
    return side === "registrar"
      ? `Angaben des Registrars für die Domain ${format.host(domain)} übernommen: ${named}, ${found} statt ${recorded}`
      : `Eingetragene Angaben der Domain ${format.host(domain)} beibehalten: ${named}, ${recorded} statt ${found}`;
  },
  CodeLinkSent: ({ domain, to, until }) =>
    `Link zum Transfercode der Domain ${format.host(domain)} an ${to} gesendet, gültig bis ${format.day(until)}`,
  CodeLinkWithdrawn: ({ domain, to }) =>
    `Link zum Transfercode der Domain ${format.host(domain)} an ${to} zurückgezogen`,
  DomainOrderSent: ({ domain, to, work }) =>
    `Auftrag an ${to} gesendet: ${vocabulary.leftWork[work](format.host(domain))}`,
  DomainOrderCodeShown: ({ domain, to }) =>
    `${to} hat den Transfercode der Domain ${format.host(domain)} über den Link eines Auftrags abgerufen`,
  DomainOrderDone: ({ by, domain, work }) =>
    `${by} hat einen Auftrag erledigt: ${vocabulary.leftWork[work](format.host(domain))}`,
  DomainOrderDeclined: ({ by, domain, reason, work }) =>
    `${by} hat einen Auftrag abgelehnt: ${vocabulary.leftWork[work](format.host(domain))}, ${reason}`,
  DomainActed: ({ domain, action }) =>
    ({
      register: `Domain ${format.host(domain)} registriert`,
      transfer: `Transfer der Domain ${format.host(domain)} begonnen`,
      renew: `Domain ${format.host(domain)} verlängert`,
      sync: `Domain ${format.host(domain)} mit dem Registrar abgeglichen`,
      nameservers: `Nameserver der Domain ${format.host(domain)} geändert`,
      lock: `Transfersperre der Domain ${format.host(domain)} eingeschaltet`,
      unlock: `Transfersperre der Domain ${format.host(domain)} ausgeschaltet`,
      authCode: `Transfercode der Domain ${format.host(domain)} abgerufen`,
      contacts: `Kontakte der Domain ${format.host(domain)} geändert`,
      verification: `Bestätigung der E-Mail-Adresse des Inhaberkontakts der Domain ${format.host(domain)} angefordert`,
      records: `DNS-Einträge der Domain ${format.host(domain)} geändert`,
      forwards: `E-Mail-Weiterleitung der Domain ${format.host(domain)} geändert`,
      idProtection: `Inhaberschutz der Domain ${format.host(domain)} gesetzt`,
      hosts: `Nameserver unterhalb der Domain ${format.host(domain)} geändert`,
      sign: `DNSSEC für ${format.host(domain)} eingeschaltet`,
      unsign: `DNSSEC für ${format.host(domain)} ausgeschaltet`,
      recall: `Transfer von ${format.host(domain)} gestoppt`,
      release: `Domain ${format.host(domain)} an einen anderen Registrar übergeben`,
      removal: `Löschung der Domain ${format.host(domain)} beantragt`,
    })[action],
  ZoneChanged: ({ domain, ...change }) => {
    const { named, way } = outlineOf(change);
    const what = listed(format, named);
    return {
      added: `DNS-Einträge der Domain ${format.host(domain)} angelegt: ${what}`,
      removed: `DNS-Einträge der Domain ${format.host(domain)} gelöscht: ${what}`,
      changed: `DNS-Einträge der Domain ${format.host(domain)} geändert: ${what}`,
    }[way];
  },
  RecordsCopied: ({ added, domain }) => {
    const what = listed(format, outlineOf({ added, removed: [] }).named);
    return `DNS-Einträge der Domain ${format.host(domain)} zu ihrem Webhosting kopiert: ${what}`;
  },
  AutoRenewChanged: ({ domain, on }) =>
    `Automatische Verlängerung der Domain ${format.host(domain)} ${on ? "eingeschaltet" : "ausgeschaltet"}`,
  DomainExtraOrdered: ({ domain, extra }) =>
    `${vocabulary.domainExtra[extra]} für die Domain ${format.host(domain)} bestellt`,
  DomainExtraEnded: ({ domain, endsOn, extra }) =>
    `${vocabulary.domainExtra[extra]} der Domain ${format.host(domain)} endet am ${format.day(endsOn)}`,
  DomainsDiffer: ({ domains }) =>
    `Abweichungen bei Registraren gefunden: ${plural(format.count(domains), { one: `${format.number(domains)} Domain`, other: `${format.number(domains)} Domains` })}`,
  AffiliateJoined: () => "Am Partnerprogramm teilgenommen",
  AffiliateCodeChanged: ({ from, to }) => `Partnercode von ${from} in ${to} geändert`,
  SelfBillingAgreed: ({ isTaxed, taxNumber }) =>
    `Gutschriften vereinbart, Steuernummer ${taxNumber}, ${isTaxed ? "mit Umsatzsteuer" : "ohne Umsatzsteuer"}`,
  SelfBillingEnded: () => "Abrechnung per Gutschrift beendet",
  AffiliateStopped: () => "Partnerkonto angehalten",
  AffiliateResumed: () => "Partnerkonto fortgesetzt",
  PayoutRequested: ({ account, amount, kind }) =>
    `Auszahlung von ${format.money(amount)} auf Bankkonto ${account.ending} beantragt (${vocabulary.payoutSource[kind]})`,
  PayoutWithdrawn: ({ amount }) => `Antrag auf Auszahlung von ${format.money(amount)} zurückgezogen`,
  CreditSentBack: ({ amount, invoice: number, note }) =>
    `Erstattung von ${format.money(amount)} aus Rechnungskorrektur ${note} zu Rechnung ${number} beantragt`,
  CreditNotSentBack: ({ amount, invoice: number, note }) =>
    `Erstattung von ${format.money(amount)} aus Rechnungskorrektur ${note} zu Rechnung ${number} abgelehnt`,
  PayoutDeclined: ({ amount, reason }) => `Auszahlung von ${format.money(amount)} abgelehnt: ${reason}`,
  CommissionPaid: ({ amount }) => `${format.money(amount)} Provision als Guthaben ausgezahlt`,
  CommissionApproved: ({ amount }) => `${format.money(amount)} Provision freigegeben`,
  CommissionReversed: ({ amount }) => `${format.money(amount)} Provision zurückgenommen`,
  CommissionSettled: ({ amount, reference }) =>
    `Auszahlung von ${format.money(amount)} Provision vermerkt (${reference})`,
  BillableAdded: ({ billable }) => `Abrechnungsposten „${billable}“ hinzugefügt`,
  BillableEdited: ({ billable, cost }) =>
    cost === null
      ? `Abrechnungsposten „${billable}“ geändert`
      : `Abrechnungsposten „${billable}“ geändert: ${format.money(cost.before)} → ${format.money(cost.after)}`,
  BillableStopped: ({ billable }) => `Abrechnungsposten „${billable}“ beendet`,
  BillableDeleted: ({ billable }) => `Abrechnungsposten „${billable}“ gelöscht`,
  ExpenseAdded: ({ amount, expense, supplier }) =>
    `Ausgabe „${expense}“ bei ${supplier} erfasst: ${format.money(amount)}`,
  ExpenseEdited: ({ amount, expense, supplier }) =>
    `Ausgabe „${expense}“ bei ${supplier} geändert: ${format.money(amount)}`,
  ExpenseDeleted: ({ amount, expense, supplier }) =>
    `Ausgabe „${expense}“ bei ${supplier} gelöscht: ${format.money(amount)}`,
  ExpenseFileAdded: ({ expense, file }) => `${file} zur Ausgabe „${expense}“ hinzugefügt`,
  ExpenseFileRemoved: ({ expense, file }) => `${file} aus der Ausgabe „${expense}“ gelöscht`,
  QuoteDelivered: ({ quote }) => `Angebot ${quote} versandt`,
  QuoteMade: ({ quote, recipient, until }) =>
    recipient === null
      ? `Angebot ${quote} für die Person erstellt, der das Konto gehört, gültig bis ${format.day(until)}`
      : `Angebot ${quote} an ${recipient} gesendet, gültig bis ${format.day(until)}`,
  QuoteTaken: ({ quote }) => `Angebot ${quote} ins Konto übernommen`,
  QuoteMessaged: ({ quote }) => `Nachricht zu Angebot ${quote} geschrieben`,
  QuoteChangeRequested: ({ quote }) => `Änderung von Angebot ${quote} gewünscht`,
  QuoteRenewalRequested: ({ quote }) => `Angebot ${quote} erneut angefragt`,
  QuoteAccepted: ({ quote, invoice: number }) => `Angebot ${quote} angenommen, Rechnung ${number}`,
  QuoteOpened: ({ quote }) => `Angebot ${quote} geöffnet`,
  QuoteDeclined: ({ quote }) => `Angebot ${quote} abgelehnt`,
  CampaignMoved: ({ name, status }) => `Kampagne „${name}“: ${vocabulary.campaignStatus[status]}`,
  QuoteHeld: ({ quote }) => `Angebot ${quote} zurückgestellt`,
  QuoteWithdrawn: ({ quote }) => `Angebot ${quote} zurückgezogen`,
  ProjectCreated: ({ project }) => `Projekt „${project}“ angelegt`,
  ProjectEdited: ({ changes, project }) =>
    different(inWords, `Projekt „${project}“ bearbeitet`, ({ field }) => vocabulary.projectField[field], changes),
  ProjectDeleted: ({ project }) => `Projekt „${project}“ gelöscht`,
  TaskAdded: ({ project, projectTask: task }) => `Aufgabe „${task}“ zum Projekt „${project}“ hinzugefügt`,
  TaskEdited: ({ project, projectTask: task }) => `Aufgabe „${task}“ im Projekt „${project}“ bearbeitet`,
  TaskDone: ({ project, projectTask: task }) => `Aufgabe „${task}“ im Projekt „${project}“ als erledigt markiert`,
  TaskReopened: ({ project, projectTask: task }) =>
    `Aufgabe „${task}“ im Projekt „${project}“ als nicht erledigt markiert`,
  TaskRemoved: ({ project, projectTask: task }) => `Aufgabe „${task}“ des Projekts „${project}“ gelöscht`,
  TasksArranged: ({ project }) => `Aufgaben des Projekts „${project}“ neu geordnet`,
  TaskListTaken: ({ list, project }) => `Aufgaben der Liste „${list}“ zum Projekt „${project}“ hinzugefügt`,
  TimerStarted: ({ project }) => `Zeitmessung im Projekt „${project}“ gestartet`,
  TimerStopped: ({ minutes, project }) => `Zeitmessung im Projekt „${project}“ nach ${format.minutes(minutes)} beendet`,
  TimeEntered: ({ minutes, project }) => `${format.minutes(minutes)} Arbeitszeit im Projekt „${project}“ erfasst`,
  TimeEdited: ({ project }) => `Arbeitszeit im Projekt „${project}“ bearbeitet`,
  TimeRemoved: ({ project }) => `Arbeitszeit im Projekt „${project}“ gelöscht`,
  TimeBilled: ({ amount, minutes, project }) =>
    `${format.minutes(minutes)} Arbeitszeit im Projekt „${project}“ für ${format.money(amount)} abgerechnet`,
  ProjectFileAdded: ({ file, project }) => `${file} zum Projekt „${project}“ hinzugefügt`,
  ProjectFileRemoved: ({ file, project }) => `${file} aus dem Projekt „${project}“ gelöscht`,
  ProjectNoted: ({ project }) => `Nachricht an das Team im Projekt „${project}“ geschrieben`,
  ProjectMessaged: ({ project }) => `Nachricht an die Kundschaft im Projekt „${project}“ geschrieben`,
  ProjectAnswered: ({ project }) => `Nachricht im Projekt „${project}“ geschrieben`,
  TaskConfirmed: ({ project, projectTask: task }) => `Aufgabe „${task}“ im Projekt „${project}“ bestätigt`,
  TaskReturned: ({ project, projectTask: task }) => `Aufgabe „${task}“ im Projekt „${project}“ zurückgegeben`,
  ProjectTicketLinked: ({ project, ticket }) => `Anfrage ${ticket} mit dem Projekt „${project}“ verknüpft`,
  ProjectTicketUnlinked: ({ project, ticket }) =>
    `Verknüpfung der Anfrage ${ticket} mit dem Projekt „${project}“ gelöst`,
  ProjectInvoiceLinked: ({ invoice: number, project }) => `Rechnung ${number} mit dem Projekt „${project}“ verknüpft`,
  ProjectInvoiceUnlinked: ({ invoice: number, project }) =>
    `Verknüpfung der Rechnung ${number} mit dem Projekt „${project}“ gelöst`,
  MessageSent: ({ subject, customers }) =>
    `Nachricht „${subject}“ an ${plural(format.count(customers), {
      one: `${format.number(customers)} Kundenkonto`,
      other: `${format.number(customers)} Kundenkonten`,
    })} gesendet`,
  MessageTakenBack: ({ subject }) => `Nachricht „${subject}“ vor dem Versand zurückgenommen`,
  TicketOpened: ({ ticket }) => `Anfrage ${ticket} eröffnet`,
  TicketReplied: ({ ticket }) => `Anfrage ${ticket} beantwortet`,
  TicketNoted: ({ ticket }) => `Interne Notiz zu Anfrage ${ticket} hinzugefügt`,
  TicketMailAdmitted: ({ sender, ticket }) => `E-Mail von ${sender} in Anfrage ${ticket} angenommen`,
  TicketMailDismissed: ({ sender, ticket }) => `E-Mail von ${sender} in Anfrage ${ticket} abgelehnt`,
  TicketEdited: ({ ticket, changes }) =>
    different(inWords, `Anfrage ${ticket} bearbeitet`, ({ field }) => vocabulary.ticketField[field], changes),
  TicketFieldsChanged: ({ fields, ticket }) =>
    `${format.list(Array.map(fields, (name) => `„${name}“`))} in Anfrage ${ticket} geändert`,
  TicketFieldPasswordShown: ({ field, ticket }) => `Passwort unter „${field}“ in Anfrage ${ticket} angezeigt`,
  TicketDeleted: ({ ticket }) => `Anfrage ${ticket} gelöscht`,
  TicketsMerged: ({ ticket, merged }) => `${format.list(merged)} mit Anfrage ${ticket} zusammengeführt`,
  TicketsSeparated: ({ ticket, other }) => `Anfrage ${ticket} wieder von ${other} getrennt`,
  TicketSplit: ({ ticket, into }) => `Nachrichten aus Anfrage ${ticket} in die neue Anfrage ${into} verschoben`,
  TicketRedacted: ({ ticket }) => `Text in der Anfrage ${ticket} geschwärzt`,
  TicketMessageDeleted: ({ ticket }) => `Nachricht in Anfrage ${ticket} gelöscht`,
  TicketRuled: ({ rule, ticket }) => `Regel „${rule}“ auf Anfrage ${ticket} angewendet`,
  TicketReplyDue: ({ ticket }) => `Team daran erinnert, dass eine Antwort auf Anfrage ${ticket} fällig ist`,
  TicketPlanned: ({ ticket }) => `Aktion für Anfrage ${ticket} geplant`,
  TicketPlanSettled: ({ state, ticket }) =>
    ({
      done: `Geplante Aktion für Anfrage ${ticket} ausgeführt`,
      dropped: `Geplante Aktion für Anfrage ${ticket} abgebrochen`,
      unmet: `Geplante Aktion für Anfrage ${ticket} nicht ausgeführt: Bedingungen nicht erfüllt`,
      failed: `Geplante Aktion für Anfrage ${ticket} fehlgeschlagen`,
    })[state],
  TicketJudged: ({ ticket }) => `Support in Anfrage ${ticket} bewertet`,
  TicketLinkSent: ({ ticket }) => `Neuer Link zur Anfrage ${ticket} gesendet`,
  TicketsClaimed: ({ tickets }) => `Anfragen aus der Zeit vor dem Konto übernommen: ${format.list(tickets)}`,
  TicketClosed: ({ ticket }) => `Anfrage ${ticket} geschlossen`,
  TicketReopened: ({ ticket }) => `Anfrage ${ticket} wieder geöffnet`,
  AccountCreated: ({ signUp }) =>
    signUp === undefined ? "Konto angelegt" : `Konto angelegt (${signedUpWith(format, signUp)})`,
  AccountClosed: () => "Konto geschlossen",
  ClosurePlanned: ({ closesOn, erasesOn }) =>
    erasesOn === null
      ? `Schließen des Kontos am ${format.day(closesOn)} festgelegt`
      : `Schließen des Kontos am ${format.day(closesOn)} festgelegt; Löschen der Daten am ${format.day(erasesOn)}`,
  ClosureWithdrawn: () => "Schließen des Kontos zurückgenommen",
  DataRequested: ({ dueOn, kind }) =>
    `Angefragt: ${vocabulary.dataRequestKind[kind]}; Antwort bis ${format.day(dueOn)}`,
  DataRequestWithdrawn: ({ kind }) => `Anfrage zurückgezogen: ${vocabulary.dataRequestKind[kind]}`,
  DataRequestAnswered: ({ isGranted, kind }) =>
    `${isGranted ? "Anfrage beantwortet" : "Anfrage abgelehnt"}: ${vocabulary.dataRequestKind[kind]}`,
  DataRequestPostponed: ({ kind, until }) =>
    `Anfrage auf ${format.day(until)} verschoben: ${vocabulary.dataRequestKind[kind]}`,
  ErasurePlanned: ({ day }) =>
    day === null
      ? "Tag für das Löschen der Kundendaten aufgehoben"
      : `Löschen der Kundendaten am ${format.day(day)} festgelegt`,
  CustomerErased: () => "Kundendaten gelöscht; Buchungen bleiben",
  CustomersMerged: ({ from }) => `Konto ${from} mit diesem zusammengeführt`,
  CustomersSplit: ({ from }) => `Wieder von Konto ${from} getrennt`,
  DuplicateIgnored: () => "Als keine Dublette eines ähnlichen Kontos gekennzeichnet",
  DuplicateRestored: () => "Wieder als mögliche Dublette eines anderen Kontos geführt",
  AccountMarked: ({ status }) =>
    ({ active: "Als aktiv gekennzeichnet", inactive: "Als inaktiv gekennzeichnet" })[status],
  AccountEntered: () => "In dieses Konto gewechselt",
  AccountJoined: () => "Einladung zum Konto angenommen",
  AccountLeft: () => "Konto verlassen",
  InvitationDeclined: ({ name }) => `Einladung abgelehnt: ${name}`,
  InvitationWanted: ({ name }) => `Neue Einladung angefragt: ${name}`,
  PermissionsRequested: ({ name, permissions }) => `Rechte angefragt von ${name}: ${allowed(format, permissions)}`,
  PermissionsGranted: ({ name, permissions, until }) =>
    until === null
      ? `Rechte an ${name} gegeben: ${allowed(format, permissions)}`
      : `Rechte an ${name} gegeben bis ${format.instant(until)}: ${allowed(format, permissions)}`,
  PermissionsDeclined: ({ name }) => `Rechte für ${name} abgelehnt`,
  PermissionsEnded: ({ name }) => `Befristete Rechte von ${name} beendet`,
  AccountOffered: ({ name, until }) => `Konto bis ${format.day(until)} ${name} angeboten`,
  OfferWithdrawn: ({ name }) => `Angebot des Kontos an ${name} zurückgenommen`,
  OfferDeclined: ({ name }) => `Übernahme des Kontos abgelehnt: ${name}`,
  OwnerChanged: ({ owner }) => `Konto an ${owner} übergeben`,
  ProfileChanged: ({ changes }) =>
    different(inWords, "Kontodaten geändert", ({ field }) => vocabulary.profileField[field], changes),
  TermChanged: ({ on, term }) =>
    on ? `Vereinbart: ${vocabulary.term[term]}` : `Nicht mehr vereinbart: ${vocabulary.term[term]}`,
  GroupChanged: ({ group }) =>
    group === null ? "Aus der Kundengruppe entfernt" : `In die Kundengruppe ${group} aufgenommen`,
  FieldPasswordShown: ({ field }) => `Passwort unter „${field}“ angezeigt`,
  PayerChanged: ({ payer }) =>
    payer === null ? "Rechnungen wieder auf den Namen des Kundenkontos" : `Rechnungen auf den Namen ${payer}`,
  MailsChosen: () => "Auswahl der E-Mails geändert",
  CreditUseChosen: ({ isAutomatic }) =>
    isAutomatic
      ? "Guthaben wird für neue Rechnungen verwendet"
      : "Guthaben wird nicht mehr für neue Rechnungen verwendet",
  ReceivingChosen: () => "Zustellung der Rechnungen geändert",
  ConsentGiven: ({ choice, words }) => {
    const said =
      choice === "all"
        ? "Neuigkeiten und Angeboten zugestimmt"
        : "Neuigkeiten und Angeboten einmal pro Quartal zugestimmt";
    return words === null ? said : `${said}: „${words}“`;
  },
  ConsentWithdrawn: ({ list }) =>
    list === undefined
      ? "Zustimmung zu Neuigkeiten und Angeboten widerrufen"
      : `Zustimmung zu Neuigkeiten und Angeboten durch Abmeldung bei ${list} widerrufen`,
  MailingListOrdered: ({ list }) => `Abgleich der Kundschaft mit ${list} gestartet`,
  EmailChanged: ({ email }) => `E-Mail-Adresse in ${email} geändert`,
  EmailChangeRequested: ({ email }) => `Änderung der E-Mail-Adresse in ${email} beantragt`,
  EmailRestored: ({ email }) => `E-Mail-Adresse ${email} zurückgeholt`,
  EmailVerified: () => "E-Mail-Adresse bestätigt",
  TaxIdConfirmed: ({ taxId }) => `Nummer ${taxId} von der Steuerbehörde bestätigt`,
  TaxIdUnknown: ({ taxId }) => `Nummer ${taxId} der Steuerbehörde unbekannt`,
  PasswordChanged: () => "Passwort geändert",
  PasswordRemoved: () => "Passwort entfernt",
  MailCodesAllowed: () => "Codes per E-Mail zur Anmeldung eingeschaltet",
  MailCodesForbidden: () => "Codes per E-Mail zur Anmeldung ausgeschaltet",
  SignInNoticesChosen: ({ notices }) => `E-Mails zur Anmeldung gewählt: ${noticed(format, notices)}`,
  PersonConfirmed: () => "Identität erneut bestätigt",
  PasswordResetRequested: () => "Zurücksetzen des Passworts angefordert",
  TotpEnabled: () => "Authenticator-App eingerichtet",
  TotpDisabled: () => "Authenticator-App entfernt",
  PasskeyAdded: ({ name }) => `Passkey ${name} hinzugefügt`,
  PasskeyRemoved: ({ name }) => `Passkey ${name} gelöscht`,
  SecondStepAdded: ({ name }) => `Zweiten Schritt ${name} hinzugefügt`,
  SecondStepRemoved: ({ name }) => `Zweiten Schritt ${name} gelöscht`,
  RecoveryCodesRenewed: () => "Neue Wiederherstellungscodes erzeugt",
  RecoveryCodeUsed: () => "Wiederherstellungscode verwendet",
  SecondStepsRemoved: () => "Anmeldung in zwei Schritten aufgehoben",
  LetIn: ({ device: from }) => `Anmeldung von einem anderen Gerät freigegeben: ${device(from)}`,
  LetInRefused: ({ device: from }) => `Freigabe abgelehnt: ${device(from)}`,
  SecondStepsEnding: ({ reason }) => `Anmeldung in zwei Schritten soll enden: ${reason}`,
  SecondStepsKept: () => "Anmeldung in zwei Schritten beibehalten",
  SignedIn: ({ device: from, ways }) => `Angemeldet: ${device(from)}${signedInWith(format, ways)}`,
  SignInFailed: ({ device: from, guessed }) =>
    `Anmeldung fehlgeschlagen: ${device(from)} (${vocabulary.guessed[guessed]})`,
  SessionsEnded: ({ name, sessions }) =>
    `${name} an ${plural(format.count(sessions), { one: `${format.number(sessions)} Ort`, other: `${format.number(sessions)} Orten` })} abgemeldet`,
  EntryLinkMade: ({ name }) => `Anmeldelink für ${name} erstellt`,
  PhonePinMade: () => "Telefon-PIN erstellt",
  IdentityConnected: ({ name }) => `Konto bei ${name} verbunden`,
  IdentityDisconnected: ({ name }) => `Konto bei ${name} getrennt`,
  ApplicationAllowed: ({ name }) => `Anwendung ${name} zugelassen`,
  ApplicationWithdrawn: ({ name }) => `Erlaubnis für ${name} widerrufen`,
  ApplicationSecretRenewed: ({ name }) => `Geheimnis von ${name} erneuert`,
  ApiKeyReplaced: (replaced) => keyReplaced(format, "API-Schlüssel", replaced),
  AccountKeyReplaced: (replaced) => keyReplaced(format, "API-Schlüssel des Kontos", replaced),
  SecretReplaced: ({ name, secret }) => `„${secret}“ von ${name} ersetzt`,
  SigningKeyReplaced: () => "Signaturschlüssel für Anwendungen ersetzt",
  CalendarShared: () => "iCal-Adresse für den Kalender angelegt",
  CalendarUnshared: () => "iCal-Adresse des Kalenders widerrufen",
  ColleagueLeft: ({ name }) => `Administrationskonto ${name} gesperrt`,
  SiteClosingPlanned: ({ endsAt, startsAt }) =>
    endsAt === null
      ? `Schließung der Seiten für ${format.instant(startsAt)} geplant`
      : `Schließung der Seiten für ${format.instants({ from: startsAt, until: endsAt })} geplant`,
  SiteClosingDropped: ({ startsAt }) => `Geplante Schließung der Seiten für ${format.instant(startsAt)} aufgehoben`,
  SiteOpened: () => "Seiten für die Kundschaft geöffnet",
  ColleagueLeaving: ({ at, name }) => `Sperrung des Administrationskontos ${name} für ${format.instant(at)} geplant`,
  ColleagueStays: ({ name }) => `Geplante Sperrung des Administrationskontos ${name} aufgehoben`,
  ColleagueReturned: ({ name }) => `Administrationskonto ${name} entsperrt`,
  ColleagueArrived: ({ role, service }) => `Erste Anmeldung über ${service}, mit der Rolle ${role}`,
  RoleGivenByService: ({ role, service }) => `Rolle ${role} durch ${service} erhalten`,
  EmergencyAccountSet: ({ name, on }) =>
    on
      ? `Administrationskonto ${name} zum Notfallkonto gemacht`
      : `Administrationskonto ${name} ist kein Notfallkonto mehr`,
  AccessRequested: () => "Weitere Rechte angefragt",
  AccessDeclined: ({ name }) => `Anfrage von Rechten des Administrationskontos ${name} abgelehnt`,
  LookedAsRole: ({ name }) => `Verwaltung als Rolle ${name} angesehen`,
  PhonePinCompared: ({ isRight }) => (isRight ? "Telefon-PIN richtig" : "Telefon-PIN falsch"),
  PhoneCodeSent: () => "Code für ein Telefonat gesendet",
  PhoneCodeCompared: ({ isRight }) => (isRight ? "Code für ein Telefonat richtig" : "Code für ein Telefonat falsch"),
  EntryLinksAllowed: ({ on }) => (on ? "Anmeldelinks erlaubt" : "Anmeldelinks nicht mehr erlaubt"),
  SignInServiceSwitched: ({ on, service }) =>
    on ? `Anmeldung mit ${service} angeboten` : `Anmeldung mit ${service} nicht mehr angeboten`,
  MailsSwitched: ({ on }) => (on ? "E-Mail-Versand wieder aufgenommen" : "E-Mail-Versand angehalten"),
  MailReturned: ({ reason, recipient }) => `E-Mail an ${recipient} zurückgekommen: ${reason}`,
  VisitorBlocked: ({ network }) =>
    `Anmeldung am Teambereich aus ${network} vorübergehend gesperrt: zu viele Fehlversuche`,
  ErrandBegun: ({ as, mayChange, minutes, reason }) => {
    const errand = `Konto als ${as} für ${format.minutes(minutes)} geöffnet, ${mayChange ? "mit Änderungen" : "nur zum Lesen"}`;
    return reason === "" ? errand : `${errand}: ${reason}`;
  },
  TodoAdded: ({ todo }) => `Aufgabe „${todo}“ hinzugefügt`,
  TodoEdited: ({ todo }) => `Aufgabe „${todo}“ bearbeitet`,
  TodoHanded: ({ from, to, todo }) => {
    if (to === null)
      return from === null
        ? `Aufgabe „${todo}“ für alle freigegeben`
        : `Aufgabe „${todo}“ von ${from.name} zurückgenommen`;
    return from === null
      ? `Aufgabe „${todo}“ an ${to.name} übergeben`
      : `Aufgabe „${todo}“ von ${from.name} an ${to.name} übergeben`;
  },
  TodoDone: ({ todo }) => `Aufgabe „${todo}“ als erledigt markiert`,
  TodoReopened: ({ todo }) => `Aufgabe „${todo}“ als nicht erledigt markiert`,
  TodoStepHanded: ({ from, step, to, todo }) => {
    if (to === null) return `Schritt „${step}“ der Aufgabe „${todo}“ wieder bei der Aufgabe belassen`;
    return from === null
      ? `Schritt „${step}“ der Aufgabe „${todo}“ an ${to.name} übergeben`
      : `Schritt „${step}“ der Aufgabe „${todo}“ von ${from.name} an ${to.name} übergeben`;
  },
  TodoStepDone: ({ step, todo }) => `Schritt „${step}“ der Aufgabe „${todo}“ als erledigt markiert`,
  TodoStepReopened: ({ step, todo }) => `Schritt „${step}“ der Aufgabe „${todo}“ als nicht erledigt markiert`,
  TodoRemoved: ({ todo }) => `Aufgabe „${todo}“ gelöscht`,
  RecordSaved: ({ record, name }) => `${records[record]} „${name}“ gespeichert`,
  IssueTold: ({ name, status }) => `Netzwerkmeldung „${name}“: ${vocabulary.issueStatus[status]}`,
  PageAdded: ({ name }) => `Seite „${name}“ angelegt`,
  PagePublished: ({ name, number }) => `Version ${number} der Seite „${name}“ veröffentlicht`,
  PageWithdrawn: ({ name }) => `Seite „${name}“ zurückgezogen`,
  VersionReleased: ({ name, number }) =>
    number === null ? `Neue Version von „${name}“` : `Version ${number} von „${name}“ veröffentlicht`,
  VersionWithdrawn: ({ name, number }) =>
    number === null ? `Version von „${name}“ zurückgezogen` : `Version ${number} von „${name}“ zurückgezogen`,
  VersionOffered: ({ name, number }) =>
    number === null ? `Version von „${name}“ wieder angeboten` : `Version ${number} von „${name}“ wieder angeboten`,
  IssueCompensated: ({ customers, name, share }) =>
    `Guthaben von ${format.rate(share)} des Monatspreises zur Netzwerkmeldung „${name}“, Konten: ${format.number(customers)}`,
  FollowingChanged: () => "Benachrichtigungen zum Netzwerk geändert",
  NameWatched: ({ domain }) => `Beobachtung der Domain ${format.host(domain)} begonnen`,
  NameUnwatched: ({ domain }) => `Beobachtung der Domain ${format.host(domain)} beendet`,
  WatchedNameFree: ({ domain }) => `Beobachtete Domain ${format.host(domain)} verfügbar`,
  StockAwaited: ({ name, quantity }) => `Auf die Warteliste gesetzt: ${format.number(quantity)}\u00a0× ${name}`,
  StockForgone: ({ name }) => `Von der Warteliste genommen: ${name}`,
  StockKept: ({ name, quantity, until }) =>
    `Für die Warteliste bis ${format.instant(until)} reserviert: ${format.number(quantity)}\u00a0× ${name}`,
  StockReleased: ({ name, quantity }) =>
    `Reservierung für die Warteliste abgelaufen: ${format.number(quantity)}\u00a0× ${name}`,
  IssueFollowed: ({ name }) => `Netzwerkmeldung „${name}“ abonniert`,
  IssueUnfollowed: ({ name }) => `Netzwerkmeldung „${name}“ abbestellt`,
  FollowerAdded: () => "Netzwerkstatus ohne Konto abonniert",
  FollowerRemoved: () => "Netzwerkstatus ohne Konto abbestellt",
  ServerSilent: ({ checks, name }) => `Server „${name}“ nicht erreichbar: ${asked(format, checks)}`,
  ServerAnswering: ({ checks, name }) => `Server „${name}“ wieder erreichbar: ${asked(format, checks)}`,
  ServerEntered: ({ name }) => `Am Panel des Servers „${name}“ angemeldet`,
  CertificateTrusted: ({ fingerprint, name }) =>
    `Zertifikat ${fingerprint} des Servers „${name}“ als vertrauenswürdig bestätigt`,
  RecordDeleted: ({ record, name }) => `${records[record]} „${name}“ gelöscht`,
  TextReworded: ({ language, text }) => `Seitentext geändert (${endonymOf(language)}): ${text}`,
  ArticleSaved: ({ name }) => `Hilfeartikel „${name}“ gespeichert`,
  ArticleWritten: ({ language, name }) => `Hilfeartikel „${name}“ geschrieben (${endonymOf(language)})`,
  ArticlePublished: ({ languages, name }) =>
    `Hilfeartikel „${name}“ veröffentlicht (${format.list(Array.map(languages, (language) => endonymOf(language)))})`,
  TranslationRemoved: ({ language, name }) =>
    `Übersetzung des Hilfeartikels „${name}“ gelöscht (${endonymOf(language)})`,
  RecordsArranged: ({ record }) => `Reihenfolge geändert: ${records[record]}`,
  PromotionCodesMade: ({ prefix, count }) =>
    `${plural(format.count(count), { one: `${format.number(count)} Aktionscode`, other: `${format.number(count)} Aktionscodes` })} mit dem Anfang ${prefix} angelegt`,
  ProductTried: ({ name, server }) => `Einrichtung von ${name} auf ${server} getestet`,
  CostsChanged: ({ registrar, extensions }) =>
    `${registrar} verlangt für ${plural(format.count(extensions), { one: `${format.number(extensions)} Endung`, other: `${format.number(extensions)} Endungen` })} etwas anderes`,
  PricesAdopted: ({ extensions }) =>
    `Preise von ${plural(format.count(extensions), { one: `${format.number(extensions)} Endung`, other: `${format.number(extensions)} Endungen` })} aus den Kosten berechnet`,
  ExtensionsChanged: ({ extensions }) =>
    `${plural(format.count(extensions), { one: `${format.number(extensions)} Domainendung`, other: `${format.number(extensions)} Domainendungen` })} geändert`,
  UnionRulesAdded: ({ rules }) =>
    `${plural(format.count(rules), { one: `${format.number(rules)} Steuerregel`, other: `${format.number(rules)} Steuerregeln` })} für die Europäische Union angelegt`,
  ExchangeRatesTaken: ({ day, pricesFollowed }) =>
    pricesFollowed
      ? `Veröffentlichte Wechselkurse vom ${format.day(day)} übernommen; Preise angepasst`
      : `Veröffentlichte Wechselkurse vom ${format.day(day)} übernommen`,
  TaxRateChanged: ({ before, country, rate }) =>
    `Steuersatz für ${format.country(country)} von ${format.rate(before)} auf ${format.rate(rate)} geändert`,
  JobFailed: ({ task, subject }) =>
    `Aufgabe fehlgeschlagen: ${vocabulary.task[task]}${subject === "" ? "" : ` (${subject})`}`,
  JobRetried: ({ task, subject }) => `Fehlgeschlagene Aufgabe erneut gestartet: ${vocabulary.task[task]} (${subject})`,
  WorkAssigned: ({ from, kind, subject, to }) => {
    const work = `${vocabulary.queueKind[kind]} (${subject})`;
    if (to === null)
      return from === null ? `Arbeit für alle freigegeben: ${work}` : `Arbeit von ${from.name} zurückgenommen: ${work}`;
    return from === null
      ? `Arbeit an ${to.name} übergeben: ${work}`
      : `Arbeit von ${from.name} an ${to.name} übergeben: ${work}`;
  },
  WorkScheduled: ({ dueOn, kind, subject }) =>
    dueOn === null
      ? `Frist für Arbeit aufgehoben: ${vocabulary.queueKind[kind]} (${subject})`
      : `Frist für Arbeit auf den ${format.day(dueOn)} gesetzt: ${vocabulary.queueKind[kind]} (${subject})`,
  JobDismissed: ({ task, subject }) => `Fehlgeschlagene Aufgabe verworfen: ${vocabulary.task[task]} (${subject})`,
  TaskPostponed: ({ name, note, task, until }) => {
    const what = `${vocabulary.scheduledTask[task]}, ${name}${note === "" ? "" : ` – ${note}`}`;
    return until === null ? `Einmal ausgelassen: ${what}` : `Bis ${format.day(until)} verschoben: ${what}`;
  },
  DailyWorkOrdered: ({ tasks }) =>
    tasks === null
      ? "Tägliche Arbeiten von Hand gestartet"
      : `Aufgaben der täglichen Arbeiten von Hand gestartet: ${dailyTasks(format, tasks)}`,
  HookTested: ({ hook }) => `Test über die Benachrichtigung ${hook} gesendet`,
  ExportDownloaded: ({ name }) => `Export „${name}“ heruntergeladen`,
  ReportDownloaded: ({ report }) => `Bericht „${report}“ heruntergeladen`,
  ListExported: ({ kind }) => `Liste exportiert: ${vocabulary.takenList[kind]}`,
  ReportsSent: ({ reports }) => `Berichte versendet: ${reports}`,
  BooksHandedOver: ({ entries, month }) =>
    `Buchhaltung für ${format.month(month)} übergeben: ${plural(format.count(entries), { one: `${format.number(entries)} Buchung`, other: `${format.number(entries)} Buchungen` })}`,
  BooksTakenBack: ({ month }) => `Übergabe der Buchhaltung für ${format.month(month)} zurückgenommen`,
  TaxReturnFiled: ({ name, span }) => `Als abgegeben vermerkt: ${name}, ${format.span(span)}`,
  TaxFilingTakenBack: ({ name, span }) => `Nicht mehr als abgegeben vermerkt: ${name}, ${format.span(span)}`,
  DailyWorkDone: ({ failures, tasks }) => {
    const failed = plural(format.count(failures), {
      one: `${format.number(failures)} Fehler`,
      other: `${format.number(failures)} Fehlern`,
    });
    if (tasks === null)
      return failures === 0 ? "Tägliche Arbeiten abgeschlossen" : `Tägliche Arbeiten mit ${failed} abgeschlossen`;
    return failures === 0
      ? `Aufgaben der täglichen Arbeiten abgeschlossen: ${dailyTasks(format, tasks)}`
      : `Aufgaben der täglichen Arbeiten mit ${failed} abgeschlossen: ${dailyTasks(format, tasks)}`;
  },
  HostedLooksOrdered: ({ names }) =>
    `Erneute Prüfung von ${plural(format.count(names), { one: `${format.number(names)} Domainnamen`, other: `${format.number(names)} Domainnamen` })} angestoßen`,
  DomainSyncsOrdered: ({ domains }) =>
    `Abgleich von ${plural(format.count(domains), { one: `${format.number(domains)} Domain`, other: `${format.number(domains)} Domains` })} mit den Registraren angestoßen`,
  FileHomeChanged: ({ fileKind, store }) =>
    `Ablageort von Dateien geändert: ${vocabulary.fileKind[fileKind]} → ${store ?? "dieser Server"}`,
  FilesMoved: ({ fileKind, files }) =>
    `${plural(format.count(files), { one: `${format.number(files)} Datei`, other: `${format.number(files)} Dateien` })} verschoben: ${vocabulary.fileKind[fileKind]}`,
  SecretsResealed: ({ secrets }) =>
    `${plural(format.count(secrets), { one: `${format.number(secrets)} hinterlegtes Geheimnis`, other: `${format.number(secrets)} hinterlegte Geheimnisse` })} mit dem neuen Schlüssel verschlüsselt`,
  FileHeld: ({ name, scan }) =>
    scan._tag === "TooLarge"
      ? `Datei ${name} durch die Virenprüfung gesperrt, da sie zu groß dafür ist`
      : scan.what === null
        ? `Datei ${name} durch die Virenprüfung gesperrt`
        : `Datei ${name} durch die Virenprüfung gesperrt: ${scan.what}`,
  FileReleased: ({ name }) => `Gesperrte Datei ${name} freigegeben`,
  BackupsPlanned: ({ isSealed, keepDays, where }) => {
    const kept = plural(format.count(keepDays), {
      one: `${format.number(keepDays)} Tag`,
      other: `${format.number(keepDays)} Tage`,
    });
    return isSealed
      ? `Verschlüsselte Sicherungen nach ${where}, aufbewahrt für ${kept}`
      : `Sicherungen nach ${where} ohne Verschlüsselung, aufbewahrt für ${kept}`;
  },
  BackupsStopped: () => "Sicherungen ausgeschaltet",
  BackupsSealed: ({ recipient }) => `Sicherungen für den öffentlichen Schlüssel ${recipient} verschlüsselt`,
  BackupSealProven: ({ recipient }) => `Privaten Schlüssel zu ${recipient} bestätigt`,
  BackupsUnsealed: () => "Verschlüsselung der Sicherungen ausgeschaltet",
  BackupKeyMade: () => "Neuen Schlüssel für den Sicherungsserver erstellt",
  BackupMade: ({ name, size }) => `Sicherung ${name} erstellt (${format.fileSize(size)})`,
  BackupTaken: ({ name }) => `Sicherung ${name} heruntergeladen`,
  ImportDone: ({ added, source }) =>
    `${plural(format.count(added), { one: `${format.number(added)} Datensatz`, other: `${format.number(added)} Datensätze` })} aus ${source} übernommen`,
  WorkResumed: ({ madeAt }) => `Arbeit nach Wiederherstellung der Sicherung vom ${format.instant(madeAt)} fortgesetzt`,
  EventReported: ({ address, name, text }) =>
    `${name}${text === "" ? "" : `: ${text}`}${address === null ? "" : ` (${address})`}`,
  VersionChanged: ({ backup, from, to }) =>
    from === null
      ? `Erweiterungen von wsctl ${to} aktualisiert; Sicherung davor: ${backup}`
      : `wsctl von ${from} auf ${to} aktualisiert; Sicherung davor: ${backup}`,
  NoteAdded: ({ sticky }) => (sticky ? "Angeheftete Notiz hinzugefügt" : "Notiz hinzugefügt"),
  NoteEdited: ({ sticky }) => (sticky ? "Angeheftete Notiz geändert" : "Notiz geändert"),
  NoteRemoved: () => "Notiz gelöscht",
  AccountFileAdded: ({ shared, title }) =>
    shared ? `Datei „${title}“ für das Kundenkonto freigegeben` : `Datei „${title}“ hinzugefügt`,
  AccountFileChanged: ({ shared, title }) =>
    shared
      ? `Datei „${title}“ geändert, sichtbar für das Kundenkonto`
      : `Datei „${title}“ geändert, sichtbar nur für das Team`,
  AccountFileRemoved: ({ title }) => `Datei „${title}“ gelöscht`,
  TicketFeeProposed: ({ amount, description, ticket }) =>
    `„${description}“ für ${format.money(amount)} in Anfrage ${ticket} vorgeschlagen`,
  TicketFeeAccepted: ({ amount, description, ticket }) =>
    `„${description}“ für ${format.money(amount)} in Anfrage ${ticket} angenommen`,
  TicketFeeDeclined: ({ amount, description, ticket }) =>
    `„${description}“ für ${format.money(amount)} in Anfrage ${ticket} abgelehnt`,
  TicketFeeWithdrawn: ({ amount, description, ticket }) =>
    `„${description}“ für ${format.money(amount)} in Anfrage ${ticket} zurückgezogen`,
  ProjectAgreed: ({ amount, project }) => `${format.money(amount)} für das Projekt „${project}“ vereinbart`,
  ProjectPriceBilled: ({ amount, project }) => `Projekt „${project}“ für ${format.money(amount)} abgerechnet`,
  TicketBilled: ({ amount, description, ticket }) =>
    `${format.money(amount)} für „${description}“ in Anfrage ${ticket} abgerechnet`,
  TicketOrdered: ({ order, ticket }) => `Bestellung ${order} aus Anfrage ${ticket} aufgegeben`,
});

export const serverFields: Messages["serverFields"] = {
  firstPrefix: "Präfix des ersten Nameservers",
  secondPrefix: "Präfix des zweiten Nameservers",
  prefixHint: "Nur für Nameserver, die auf diesem Server laufen: ns1 → ns1.example.com",
};

export const installation: Messages["installation"] = {
  full: "Voller Zugriff",
  support: "Support",
  billing: "Buchhaltung",
  onHold: "Zurückgestellt",
  inProgress: "In Bearbeitung",
  notSetUp: "wsctl ist noch nicht eingerichtet; der Link dafür steht in der Ausgabe des Servers",
};

export const event: Messages["event"] = {
  customer: "Kundenkonto",
  subject: "Betreff",
  department: "Abteilung",
  assignee: "Zuständig",
  products: (count) => plural(count, { one: "Produkt", other: "Produkte" }),
  domain: "Domain",
  total: "Gesamtbetrag",
  status: "Status",
  open: "In wsctl öffnen",
};

export const objection: Messages["objection"] = {
  fact: (name, value) => `${name}: ${value}`,
  subject: (number) => `Korrektur der Rechnung ${number}`,
  kind: "Art",
  expected: "Erwarteter Betrag",
};

export const handWork: Messages["handWork"] = {
  note: "Kein Panel; auf keinem Server wurde etwas geändert",
};
