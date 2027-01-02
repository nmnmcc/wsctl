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
import { pluralOf } from "../../Plural.ts";
import { vocabulary } from "./vocabulary.ts";

const plural = pluralOf("en");

export const device: Messages["device"] = ({ browser, system }) =>
  browser === null || system === null ? (browser ?? system ?? "Unknown device") : `${browser} on ${system}`;

export const byProgram: Messages["byProgram"] = (name, key) => `${name}, API key “${key}”`;

export const invoice: Messages["invoice"] = {
  payment: (number, company, count) =>
    plural(count, { one: `Invoice ${number} – ${company}`, other: `Invoices ${number} – ${company}` }),
  keeping: (company) => `Payment method for ${company}`,
  onward: "Continue to the payment provider",
  named: (name, domain) => `${name} – ${domain}`,
  during: (what, period) => `${what} (${period})`,
  worked: (what, hours, rate) => `${what} (${hours} h at ${rate})`,
  done: (day, what) => `${day}: ${what}`,
  projectTask: (project, task) => `${project}: ${task}`,
  option: (name, choice) => `${name}: ${choice}`,
  setupFee: (name) => `${name} – setup fee`,
  unused: (name) => `${name}, unused days`,
  promotion: (code, name) => `Promotion ${code} – ${name}`,
  bundle: (bundle, name) => `${bundle} – ${name}`,
  adjustment: (reason, name) => `${reason} – ${name}`,
  registration: (domain, n) =>
    `Registration of ${domain} for ${plural(n, { one: `${n.text} year`, other: `${n.text} years` })}`,
  transfer: (domain, n) =>
    `Transfer of ${domain} with ${plural(n, { one: `${n.text} more year`, other: `${n.text} more years` })}`,
  renewal: (domain, n) => `Renewal of ${domain} for ${plural(n, { one: `${n.text} year`, other: `${n.text} years` })}`,
  includedWith: (name) => `Included with ${name}`,
  forYears: {
    register: (n) => plural(n, { one: `Registration, ${n.text} year`, other: `Registration, ${n.text} years` }),
    transfer: (n) => plural(n, { one: `Transfer, ${n.text} more year`, other: `Transfer, ${n.text} more years` }),
  },
  change: (from, to) => `Change from ${from} to ${to}`,
  changedOptions: (name) => `Changed options for ${name}`,
  priceThen: (price) => `Price from then on: ${price}`,
  serviceGoesOn: (name) => `Renewal of ${name}`,
  domainGoesOn: "Renewal",
  usage: (metric, what) => `${metric}: ${what}`,
  used: {
    average: (used, included) => `Average of the days: ${used}${included === null ? "" : `, included: ${included}`}`,
    sum: (used, included) => `Used: ${used}${included === null ? "" : `, included: ${included}`}`,
  },
  charged: (quantity, price, part, amount) =>
    `${quantity} × ${price}${part === null ? "" : ` × ${part} of the month`} = ${amount}`,
  quote: (number, subject) => `Quote ${number}: ${subject}`,
  deposit: (share, what) => `Deposit (${share}): ${what}`,
  rest: (share, what) => `Remainder (${share}): ${what}`,
  lateFee: "Late fee",
  late: {
    grace: (domain) => `Late renewal fee for ${domain}`,
    redemption: (domain) => `Redemption fee for ${domain}`,
  },
  funds: "Account credit",
  refunded: "Payment refunded",
  withdrawn: "Invoice cancelled",
  replaced: "Replaced by another invoice",
  taxIdConfirmed: "VAT number confirmed, reverse charge",
  paidLate: "Payment overdue",
  neverPaid: "Not paid",
  waived: "Remainder waived",
  serviceEnds: "Service not continued",
  handedOver: "Moved to another customer",
  paused: "Not billed during a suspension",
  notRenewed: "Domain not renewed",
  extraEnds: "Domain extra ended",
  changeWithdrawn: "Change withdrawn",
  orderWithdrawn: "Order cancelled",
  contractWithdrawn: "Withdrawal from the contract",
};

export const suspension: Messages["suspension"] = {
  Overdue: () => "Payment overdue",
  WithParent: () => "Main service suspended",
  Limit: () => "Usage limit for this month reached",
  Staff: ({ note }) => (note === "" ? "Decision by staff" : note),
};

export const credit: Messages["credit"] = () => ({
  Applied: ({ invoice: number }) => `Used for invoice ${number}`,
  Overpaid: ({ invoice: number }) => `Overpayment of invoice ${number}`,
  FundsAdded: ({ invoice: number }) => `Bought with invoice ${number}`,
  Received: ({ payment }) => `Payment ${payment}`,
  PaidOut: ({ payment }) => `Paid out: ${payment}`,
  InvoiceCancelled: ({ invoice: number }) => `Returned from cancelled invoice ${number}`,
  InvoiceReduced: ({ invoice: number }) => `Returned from reduced invoice ${number}`,
  PaymentCredited: ({ payment }) => `Refund of payment ${payment}`,
  OrderWithdrawn: ({ order }) => `Paid for cancelled order ${order}`,
  RefundTaken: ({ refund }) => `Paid out with refund ${refund}`,
  PaymentStruck: ({ payment }) => `Payment ${payment} reversed`,
  WrittenOff: ({ refund }) => `Written off: refund ${refund} included credit already spent`,
  Commission: () => "Affiliate commission",
  PayoutRequested: () => "To be paid out to a bank account",
  PayoutReturned: () => "Payout not made",
  Imported: () => "Imported from the earlier system",
  Adjusted: ({ note }) => note,
});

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
  Array.isReadonlyArrayEmpty(notices) ? "none" : list(Array.map(notices, (notice) => vocabulary.signInNotice[notice]));

const allowed = (format: Format, permissions: ReadonlyArray<ContactPermission>) =>
  format.list(Array.map(permissions, (each) => vocabulary.contactPermission[each]));

/** The same for the key of an administrator and that of an account. */
const keyReplaced = ({ day }: Format, what: string, { name, until }: KeyReplaced): string =>
  `Replaced ${what} ${name}; the previous one works until ${day(until)}`;

export const activity: Messages["activity"] = (format, inWords) => ({
  DraftCreated: ({ total }) => `Drafted an invoice of ${format.money(total)}`,
  DraftDeleted: ({ total }) => `Deleted an invoice draft of ${format.money(total)}`,
  DraftEdited: () => "Edited an invoice draft",
  DraftCancelled: () => "Cancelled an invoice draft",
  InvoiceCreated: ({ invoice: number, total }) => `Created invoice ${number} for ${format.money(total)}`,
  InvoiceIssued: ({ invoice: number }) => `Issued invoice ${number}`,
  InvoiceOpened: ({ invoice: number }) => `Opened invoice ${number}`,
  InvoiceEdited: ({ invoice: number }) => `Edited invoice ${number}`,
  InvoiceReduced: ({ invoice: number }) => `Removed items from invoice ${number}`,
  InvoiceCancelled: ({ invoice: number }) => `Cancelled invoice ${number}`,
  InvoicePaid: ({ invoice: number }) => `Invoice ${number} paid`,
  LateFeeAdded: ({ invoice: number, fee }) => `Added a late fee of ${format.money(fee)} to invoice ${number}`,
  InvoiceDeferred: ({ invoice: number, due }) => `Extended the due date of invoice ${number} to ${format.day(due)}`,
  InvoiceResent: ({ invoice: number }) => `Sent invoice ${number} again`,
  InvoiceWayChosen: ({ invoice: number, gateway }) =>
    gateway === ""
      ? `Cleared the payment provider of invoice ${number}`
      : `Set the payment provider of invoice ${number}: ${gateway}`,
  GatewayReplaced: ({ former, gateway }) =>
    gateway === ""
      ? `Left the payment provider ${former}, without another one`
      : `Replaced the payment provider ${former} with ${gateway}`,
  InvoiceReplaced: ({ invoice: number, by }) => `Replaced invoice ${number} with ${by}`,
  InvoiceHeld: ({ invoice: number, hold }) => `Put invoice ${number} on hold: ${vocabulary.hold[hold]}`,
  ChargeOrdered: ({ invoice: number }) => `Had invoice ${number} charged`,
  SuspensionOrdered: ({ invoice: number }) => `Had the services of invoice ${number} suspended`,
  InvoiceReleased: ({ invoice: number }) => `Took invoice ${number} off hold`,
  InvoiceReopened: ({ invoice: number }) => `Reopened invoice ${number}`,
  CreditNoteIssued: ({ invoice: number, note, total }) =>
    `Issued credit note ${note} for ${format.money(total)} on invoice ${number}`,
  DebitNoteIssued: ({ invoice: number, note, total }) =>
    `Issued debit note ${note} for ${format.money(total)} on invoice ${number}`,
  PaymentStruck: ({ invoice: number, amount, reference }) =>
    `Reversed payment ${reference} of ${format.money(amount)} for invoice ${number}`,
  NumberAdvanced: ({ document, number }) => `Set the next number: ${vocabulary.documentKind[document]} ${number}`,
  PaymentReceived: ({ invoice: number, amount, gateway, reference }) =>
    `Received ${format.money(amount)} for invoice ${number} (${gateway}, ${reference})`,
  CreditUsed: ({ invoice: number, amount }) => `Paid ${format.money(amount)} of invoice ${number} with credit`,
  PaymentRefunded: ({ invoice: number, amount, reference }) =>
    `Refunded ${format.money(amount)} of payment ${reference} for invoice ${number}`,
  PaymentCredited: ({ invoice: number, amount, reference }) =>
    `Converted ${format.money(amount)} of payment ${reference} for invoice ${number} to credit`,
  PaymentBegun: ({ invoice: number, gateway, amount }) =>
    `Started a payment of ${format.money(amount)} for invoice ${number} (${gateway})`,
  PaymentFailed: ({ invoice: number, gateway, reason }) =>
    `Payment of invoice ${number} failed (${gateway}): ${reason}`,
  ChargeFailed: ({ invoice: number, gateway, method, amount, reason }) =>
    `Charge of ${format.money(amount)} for invoice ${number} failed (${gateway}${method === "" ? "" : `, ${method}`}): ${reason}`,
  RefundFailed: ({ gateway, payment, refund, reason }) =>
    `Refund ${refund} of payment ${payment} failed (${gateway}): ${reason}`,
  MoneyReceived: ({ amount, gateway, reference }) =>
    `Received ${format.money(amount)} without an invoice (${gateway}, ${reference})`,
  MoneyPaidOut: ({ amount, gateway, reference }) =>
    `Paid ${format.money(amount)} to the customer (${gateway}, ${reference})`,
  MoneyReturned: ({ amount, reference }) =>
    `Refunded ${format.money(amount)} of payment ${reference} without an invoice`,
  MoneyStruck: ({ amount, reference }) => `Reversed ${format.money(amount)} of transaction ${reference}`,
  TransactionEdited: ({ reference }) => `Edited transaction ${reference}`,
  BankStatementRead: ({ account, count }) =>
    plural(format.count(count), {
      one: `Read a bank statement of ${account}: ${format.number(count)} new payment`,
      other: `Read a bank statement of ${account}: ${format.number(count)} new payments`,
    }),
  BankEntriesIgnored: ({ count }) =>
    plural(format.count(count), {
      one: `Ignored ${format.number(count)} bank payment`,
      other: `Ignored ${format.number(count)} bank payments`,
    }),
  BankEntriesReopened: ({ count }) =>
    plural(format.count(count), {
      one: `Reopened ${format.number(count)} bank payment`,
      other: `Reopened ${format.number(count)} bank payments`,
    }),
  DebitFileMade: ({ amount, count, name }) =>
    plural(format.count(count), {
      one: `Created debit file ${name}: ${format.number(count)} direct debit, ${format.money(amount)}`,
      other: `Created debit file ${name}: ${format.number(count)} direct debits, ${format.money(amount)}`,
    }),
  DebitFileHandedIn: ({ name }) => `Handed debit file ${name} in at the bank`,
  DebitFileWithdrawn: ({ name }) => `Discarded debit file ${name}`,
  InvoicesGathered: ({ amount, invoices }) =>
    `Combined ${format.list(invoices)} into one payment of ${format.money(amount)}`,
  PaymentLinkMade: ({ amount, invoices, recipient, until }) =>
    recipient === null
      ? `Created a payment link for ${format.list(invoices)}: ${format.money(amount)}, valid until ${format.day(until)}`
      : `Sent a payment link for ${format.list(invoices)} to ${recipient}: ${format.money(amount)}, valid until ${format.day(until)}`,
  PaymentLinkWithdrawn: ({ invoices, recipient }) =>
    recipient === null
      ? `Revoked a payment link for ${format.list(invoices)}`
      : `Revoked the payment link for ${format.list(invoices)} to ${recipient}`,
  MethodLinkSent: ({ recipient, until }) =>
    `Sent ${recipient} a link to add a payment method, valid until ${format.day(until)}`,
  MethodLinkWithdrawn: ({ recipient }) => `Revoked the link sent to ${recipient} to add a payment method`,
  PaymentReminded: ({ amount, invoices }) =>
    `Sent a reminder for ${format.list(invoices)}: ${format.money(amount)} to pay`,
  PaymentMissing: ({ invoice: number }) => `Payment for invoice ${number} did not arrive in time`,
  CreditAdjusted: ({ amount, note }) => `Changed the credit by ${format.money(amount)}: ${note}`,
  StatementSent: ({ span }) => `Sent the statement for ${format.span(span)}`,
  StatementSendingChosen: ({ every }) =>
    every === null
      ? "Turned off regular statements of account"
      : every === "monthly"
        ? "Turned on monthly statements of account"
        : "Turned on quarterly statements of account",
  CustomerDataExported: ({ parts }) =>
    `Exported account data: ${format.list(Array.map(parts, (part) => vocabulary.dataPart[part]))}`,
  CustomerDataSent: ({ parts, until }) =>
    `Released a copy of the data until ${format.day(until)}: ${format.list(Array.map(parts, (part) => vocabulary.dataPart[part]))}`,
  PayMethodKept: ({ label }) => `Saved the payment method ${label}`,
  PayMethodsArranged: ({ methods }) => `Changed the order of the payment methods: ${format.list(methods)}`,
  ChargingChosen: () => "Changed how invoices are charged",
  PayMethodRemoved: ({ label }) => `Deleted the payment method ${label}`,
  PayMethodChanged: ({ label }) => `Changed the payment method ${label}`,
  PayMethodLapsed: ({ label }) => `Deleted the payment method ${label}: no longer chargeable`,
  DisputeOpened: ({ reference, payment, amount }) =>
    `Customer disputed ${format.money(amount)} of payment ${payment} (${reference})`,
  DisputeChanged: ({ reference, state }) => `Dispute ${reference}: ${vocabulary.disputeState[state]}`,
  DeliveryChanged: ({ correction, invoice: number, state }) =>
    correction === null
      ? `Invoice ${number} through Peppol: ${vocabulary.deliveryState[state]}`
      : `${vocabulary.documentKind[correction.kind]} ${correction.number} on invoice ${number} through Peppol: ${vocabulary.deliveryState[state]}`,
  DocumentSubmitted: ({ correction, invoice: number, program }) =>
    correction === null
      ? `Entered invoice ${number} in ${program}`
      : `Entered ${vocabulary.documentKind[correction.kind]} ${correction.number} on invoice ${number} in ${program}`,
  PaymentSubmitted: ({ amount, invoice: number, program, reference }) =>
    `Entered payment ${reference} for invoice ${number} in ${program}: ${format.money(amount)}`,
  DocumentCleared: ({ correction, invoice: number, state, system }) =>
    correction === null
      ? `Invoice ${number} at ${system}: ${vocabulary.clearanceState[state]}`
      : `${vocabulary.documentKind[correction.kind]} ${correction.number} on invoice ${number} at ${system}: ${vocabulary.clearanceState[state]}`,
  SupplierInvoiceReceived: ({ kind, number, source, supplier, total }) =>
    `Received from ${supplier} through ${source}: ${vocabulary.documentKind[kind]} ${number}, ${format.money(total)}`,
  SupplierInvoiceForwarded: ({ kind, number, supplier, to }) =>
    `Forwarded to ${to}: ${vocabulary.documentKind[kind]} ${number} from ${supplier}`,
  EarlierDocumentsSubmitted: ({ count, program, since }) =>
    plural(format.count(count), {
      one: `Sent ${format.number(count)} document since ${format.day(since)} to ${program}`,
      other: `Sent ${format.number(count)} documents since ${format.day(since)} to ${program}`,
    }),
  DisputeAnswered: ({ reference, isSubmitted }) =>
    isSubmitted ? `Submitted evidence for dispute ${reference}` : `Saved evidence for dispute ${reference}`,
  DisputeAccepted: ({ reference }) => `Gave up dispute ${reference}`,
  OrderPlaced: ({ order }) => `Placed order ${order}`,
  OrderAccepted: ({ order }) => `Accepted order ${order}`,
  OrderAssessed: ({ order, score, isHeld }) =>
    isHeld
      ? `Order ${order} checked for fraud: ${format.number(score)} of 100, waits for staff`
      : `Order ${order} checked for fraud: ${format.number(score)} of 100, let through`,
  OrderHeld: ({ order }) => `Order ${order} waits for staff by the rules for suspicious orders`,
  OrderCancelled: ({ cause, order }) =>
    cause === undefined ? `Cancelled order ${order}` : `Cancelled order ${order}: ${vocabulary.refusalReason[cause]}`,
  OrderMarkedFraud: ({ order }) => `Marked order ${order} as fraudulent`,
  OrderReopened: ({ order }) => `Set order ${order} back to pending`,
  OrderNoted: ({ order }) => `Changed the notes of order ${order}`,
  OrderLabelled: ({ order, label }) =>
    label === null ? `Removed the label from order ${order}` : `Labelled order ${order} “${label}”`,
  OrderLabelsSaved: ({ labels }) =>
    Array.isReadonlyArrayEmpty(labels)
      ? "Deleted all labels for orders"
      : `Changed the labels for orders: ${format.list(labels)}`,
  OrderReferred: ({ order, affiliate }) => `Assigned order ${order} to the affiliate ${affiliate}`,
  OrderNotReferred: ({ order }) => `Removed the affiliate from order ${order}`,
  OrderCredited: ({ invoice: number, order, amount }) =>
    `Converted ${format.money(amount)} of invoice ${number} to credit: order ${order} cancelled`,
  OrderBegun: ({ order }) => `Order ${order} started after the withdrawal period`,
  BeginningAsked: ({ order }) => `Requested that order ${order} start before the withdrawal period ends`,
  ContractWithdrawn: ({ amount, order }) =>
    `Withdrew from the contract of order ${order}; ${format.money(amount)} to be refunded`,
  ServiceEdited: ({ changes, service }) =>
    different(inWords, `Edited service ${service}`, ({ field }) => vocabulary.serviceField[field], changes),
  ServicePasswordShown: ({ service }) => `Looked up the password of service ${service}`,
  ConsoleOpened: ({ service }) => `Opened the console of ${service}`,
  DeedDone: ({ deed, service }) => `${inWords(deed)}: ${service}`,
  PluginDeedDone: ({ deed, page }) => `Carried out “${inWords(deed)}” on “${inWords(page)}”`,
  ServiceFieldPasswordShown: ({ field, service }) => `Looked up the password under “${field}” of service ${service}`,
  MailboxMade: ({ service, address }) => `Created the mailbox ${address} of service ${service}`,
  MailboxChanged: ({ service, address }) => `Changed the mailbox ${address} of service ${service}`,
  MailboxRemoved: ({ service, address }) => `Deleted the mailbox ${address} of service ${service}`,
  SiteForwardsChanged: ({ service }) => `Changed the forwarded addresses of service ${service}`,
  CertificateOrdered: ({ names, service }) => `Requested a certificate for ${format.list(names)}: ${service}`,
  CertificateIssued: ({ names, service }) => `Certificate for ${format.list(names)} issued: ${service}`,
  CertificateInstalled: ({ names, service }) => `Installed the certificate for ${format.list(names)}: ${service}`,
  CertificateRefused: ({ names, service }) => `Certificate for ${format.list(names)} not issued: ${service}`,
  CertificateGivenUp: ({ names, service }) => `Gave up the certificate for ${format.list(names)}: ${service}`,
  CertificateKeyShown: ({ names, service }) =>
    `Looked at the key of the certificate for ${format.list(names)}: ${service}`,
  SiteBackupOrdered: ({ service }) => `Requested a backup of service ${service}`,
  SiteBackupFailed: ({ service }) => `Backup of service ${service} failed`,
  SiteRestoreOrdered: ({ madeAt, service }) =>
    `Requested the restore of service ${service} from the backup of ${format.moment(madeAt)}`,
  SiteThingMade: ({ name, service, tool }) => `${vocabulary.siteTool[tool]} ${name} created for service ${service}`,
  SiteThingChanged: ({ name, service, tool }) => `${vocabulary.siteTool[tool]} ${name} of service ${service} changed`,
  SiteThingRemoved: ({ name, service, tool }) => `${vocabulary.siteTool[tool]} ${name} of service ${service} deleted`,
  SiteThingEntered: ({ name, service, tool }) =>
    `Signed in to ${vocabulary.siteTool[tool]} ${name} of service ${service}`,
  SshKeyAdded: ({ fingerprint, name, service }) => `Added SSH key ${name} (${fingerprint}) to service ${service}`,
  SshKeyRemoved: ({ fingerprint, name, service }) => `Deleted SSH key ${name} (${fingerprint}) from service ${service}`,
  SiteBackupDownloaded: ({ file, service }) => `Downloaded ${file} of service ${service}`,
  SiteBackupRemoved: ({ madeAt, service }) => `Deleted the backup of ${format.moment(madeAt)} of service ${service}`,
  SiteRestored: ({ madeAt, service }) => `Restored service ${service} from the backup of ${format.moment(madeAt)}`,
  SiteRestoreFailed: ({ madeAt, service }) =>
    `Service ${service} was not restored from the backup of ${format.moment(madeAt)}`,
  RelocationOrdered: ({ from, service, startsAt, to }) =>
    `Ordered the move of service ${service} from ${from} to ${to} for ${format.instant(startsAt)}`,
  ServiceRelocated: ({ from, service, to }) => `Moved service ${service} from server ${from} to server ${to}`,
  RelocationFailed: ({ from, service, to }) => `Service ${service} not moved from ${from} to ${to}`,
  RelocationCancelled: ({ from, service, to }) => `Cancelled the move of service ${service} from ${from} to ${to}`,
  FormerAccountDeleted: ({ server, service }) => `Deleted the previous account of service ${service} on ${server}`,
  UnmatchedMailChanged: ({ service }) => `Changed the handling of email to unknown addresses of service ${service}`,
  SiteRedirectsChanged: ({ service }) => `Changed the web forwards of service ${service}`,
  IpAddressGiven: ({ ip, service }) => `Gave service ${service} the IP address ${ip}`,
  IpAddressReturned: ({ ip, service }) => `Released the IP address ${ip} of service ${service}`,
  ConnectionsSwitched: ({ connection, isOpen, service }) =>
    `${isOpen ? "Allowed" : "Blocked"} for service ${service}: ${vocabulary.machineConnection[connection]}`,
  AddressNamed: ({ address, name, service }) =>
    name === null
      ? `Reset the reverse DNS of ${address} of service ${service}`
      : `Set the reverse DNS of ${address} of service ${service} to ${name}`,
  ServiceSetUp: ({ service }) => `Set up service ${service}`,
  ServiceSuspended: ({ service }) => `Suspended service ${service}`,
  ServiceUnsuspended: ({ service }) => `Resumed service ${service}`,
  ServiceTerminated: ({ service }) => `Terminated service ${service}`,
  ServiceChanged: ({ service }) => `Changed the plan of service ${service} at its panel`,
  ServicePasswordChanged: ({ service }) => `Changed the password of service ${service}`,
  PanelEntered: ({ service }) => `Signed in to the panel of service ${service}`,
  ServiceUserChanged: ({ service }) => `Moved service ${service} to its new user in the panel`,
  MachineStarted: ({ service }) => `Started the machine of service ${service}`,
  MachineShutDown: ({ service }) => `Shut down the machine of service ${service}`,
  MachineRestarted: ({ service }) => `Restarted the machine of service ${service}`,
  MachineReinstalled: ({ service }) => `Reinstalled the machine of service ${service}`,
  ForwardConsentAsked: ({ to }) => `Requested consent of ${to} to forwarded emails`,
  ForwardConsentGiven: ({ by }) => `${by} agreed to forwarded emails`,
  ForwardConsentDeclined: ({ by }) => `${by} declined forwarded emails`,
  LicenseReleased: ({ service }) => `Released the license of service ${service} from its place`,
  LicenseKeyReplaced: ({ service }) => `Replaced the license key of service ${service}`,
  PassGiven: ({ service, to, until }) =>
    `Sent ${to} a link to the control panel of ${service}, valid until ${format.moment(until)}`,
  PassWithdrawn: ({ service, to }) => `Ended the access of ${to} to the control panel of ${service}`,
  PassUsed: ({ by, service }) => `Signed in to the control panel of ${service} with the link for ${by}`,
  CancellationRequested: ({ endsOn, service }) => `Set the end of service ${service} to ${format.day(endsOn)}`,
  CancellationDismissed: ({ service }) => `Withdrew the cancellation of service ${service}`,
  UsageLimitSet: ({ limit, service }) =>
    limit === null
      ? `Lifted the usage limit of service ${service}`
      : `Limited the usage of service ${service} to ${format.money(limit)} a month`,
  UsageReported: ({ service }) => `Reported the usage of service ${service}`,
  DueDayMoved: ({ service, due }) => `Invoiced service ${service} up to its new due date, ${format.day(due)}`,
  UpgradeApplied: ({ service }) => `Changed the plan of service ${service}`,
  ChangePlanned: ({ service, startsOn }) =>
    `Scheduled a plan change for service ${service} from ${format.day(startsOn)}`,
  ChangeWithdrawn: ({ service }) => `Withdrew the change of service ${service}`,
  ServiceTakenOver: ({ service }) => `Imported service ${service} from its server`,
  ServiceLost: ({ service }) => `Ended service ${service}: no account on its server`,
  UnenteredHidden: ({ names }) => `Hid ${format.list(names)} from the items still to be added`,
  UnenteredShown: ({ names }) => `Showed ${format.list(names)} again among the items still to be added`,
  ServiceCorrected: ({ service }) => `Updated service ${service} from its server`,
  ServiceEntered: ({ service }) => `Added service ${service} manually`,
  ServiceHandedOver: ({ service, from, to }) => `Moved service ${service} from ${from} to ${to}`,
  PricesChanged: ({ of, count, day }) =>
    of === "Services"
      ? plural(format.count(count), {
          one: `Scheduled a new price for ${format.number(count)} service from ${format.day(day)}`,
          other: `Scheduled new prices for ${format.number(count)} services from ${format.day(day)}`,
        })
      : plural(format.count(count), {
          one: `Scheduled a new price for ${format.number(count)} domain from ${format.day(day)}`,
          other: `Scheduled new prices for ${format.number(count)} domains from ${format.day(day)}`,
        }),
  PriceChangeWithdrawn: ({ of, count, day }) =>
    of === "Services"
      ? plural(format.count(count), {
          one: `Withdrew the new price for ${format.number(count)} service from ${format.day(day)}`,
          other: `Withdrew the new prices for ${format.number(count)} services from ${format.day(day)}`,
        })
      : plural(format.count(count), {
          one: `Withdrew the new price for ${format.number(count)} domain from ${format.day(day)}`,
          other: `Withdrew the new prices for ${format.number(count)} domains from ${format.day(day)}`,
        }),
  DomainEdited: ({ changes, domain }) =>
    different(inWords, `Edited domain ${format.host(domain)}`, ({ field }) => vocabulary.domainField[field], changes),
  TransferPrepared: ({ domain }) => `Added the transfer code of ${format.host(domain)}`,
  DomainEntered: ({ domain }) => `Added domain ${format.host(domain)} manually`,
  DomainHandedOver: ({ domain, from, to }) => `Moved domain ${format.host(domain)} from ${from} to ${to}`,
  DomainRenewedByOther: ({ domain, until }) =>
    `Domain ${format.host(domain)} renewed until ${format.day(until)}, paid by somebody else`,
  DomainOffered: ({ domain, to, until }) =>
    `Offered the domain ${format.host(domain)} to ${to}, until ${format.day(until)}`,
  DomainOfferWithdrawn: ({ domain, to }) => `Withdrew the offer of the domain ${format.host(domain)} to ${to}`,
  DomainOfferDeclined: ({ domain, to }) => `Offer of the domain ${format.host(domain)} declined: ${to}`,
  RegistrantSettled: ({ domain, isAgreed }) =>
    isAgreed
      ? `Completed the change of registrant of ${format.host(domain)}`
      : `Kept the registrant of ${format.host(domain)}, as consent was missing`,
  DomainDifferenceSettled: ({ difference, domain, side }) => {
    const { found, recorded } = sidesOf(difference, { format, messages: { vocabulary } });
    const named = vocabulary.domainFact[difference._tag];
    return side === "registrar"
      ? `Applied the registrar’s data for the domain ${format.host(domain)}: ${named}, ${found} instead of ${recorded}`
      : `Kept the recorded data of the domain ${format.host(domain)}: ${named}, ${recorded} instead of ${found}`;
  },
  CodeLinkSent: ({ domain, to, until }) =>
    `Sent ${to} a link to the transfer code of ${format.host(domain)}, valid until ${format.day(until)}`,
  CodeLinkWithdrawn: ({ domain, to }) =>
    `Revoked the link sent to ${to} to the transfer code of ${format.host(domain)}`,
  DomainOrderSent: ({ domain, to, work }) =>
    `Sent an order to ${to}: ${vocabulary.leftWork[work](format.host(domain))}`,
  DomainOrderCodeShown: ({ domain, to }) =>
    `${to} read the transfer code of ${format.host(domain)} with the link of an order`,
  DomainOrderDone: ({ by, domain, work }) =>
    `${by} completed an order: ${vocabulary.leftWork[work](format.host(domain))}`,
  DomainOrderDeclined: ({ by, domain, reason, work }) =>
    `${by} declined an order: ${vocabulary.leftWork[work](format.host(domain))}, ${reason}`,
  DomainActed: ({ domain, action }) =>
    ({
      register: `Registered ${format.host(domain)}`,
      transfer: `Started the transfer of ${format.host(domain)}`,
      renew: `Renewed ${format.host(domain)}`,
      sync: `Synchronised ${format.host(domain)} with its registrar`,
      nameservers: `Changed the name servers of ${format.host(domain)}`,
      lock: `Locked ${format.host(domain)} against transfers`,
      unlock: `Unlocked ${format.host(domain)} for transfers`,
      authCode: `Requested the transfer code of ${format.host(domain)}`,
      contacts: `Changed the contacts of ${format.host(domain)}`,
      verification: `Asked the registrant of ${format.host(domain)} to confirm their email address`,
      records: `Changed the DNS records of ${format.host(domain)}`,
      forwards: `Changed the email forwarding of ${format.host(domain)}`,
      idProtection: `Set the ID protection of ${format.host(domain)}`,
      hosts: `Changed the name servers below ${format.host(domain)}`,
      sign: `Turned on DNSSEC for ${format.host(domain)}`,
      unsign: `Turned off DNSSEC for ${format.host(domain)}`,
      recall: `Stopped the transfer of ${format.host(domain)}`,
      release: `Handed ${format.host(domain)} over to another registrar`,
      removal: `Requested the deletion of ${format.host(domain)}`,
    })[action],
  ZoneChanged: ({ domain, ...change }) => {
    const { named, way } = outlineOf(change);
    const what = listed(format, named);
    return {
      added: `Added DNS records of ${format.host(domain)}: ${what}`,
      removed: `Deleted DNS records of ${format.host(domain)}: ${what}`,
      changed: `Changed DNS records of ${format.host(domain)}: ${what}`,
    }[way];
  },
  RecordsCopied: ({ added, domain }) => {
    const what = listed(format, outlineOf({ added, removed: [] }).named);
    return `Copied DNS records of ${format.host(domain)} to its hosting: ${what}`;
  },
  AutoRenewChanged: ({ domain, on }) =>
    on ? `Turned on auto-renewal of ${format.host(domain)}` : `Turned off auto-renewal of ${format.host(domain)}`,
  DomainExtraOrdered: ({ domain, extra }) => `Ordered ${vocabulary.domainExtra[extra]} for ${format.host(domain)}`,
  DomainExtraEnded: ({ domain, endsOn, extra }) =>
    `${vocabulary.domainExtra[extra]} of ${format.host(domain)} ends on ${format.day(endsOn)}`,
  DomainsDiffer: ({ domains }) =>
    `Found differences at registrars: ${plural(format.count(domains), { one: `${format.number(domains)} domain`, other: `${format.number(domains)} domains` })}`,
  AffiliateJoined: () => "Joined the affiliate programme",
  AffiliateCodeChanged: ({ from, to }) => `Changed the affiliate code from ${from} to ${to}`,
  SelfBillingAgreed: ({ isTaxed, taxNumber }) =>
    `Agreed to self-billing invoices, tax number ${taxNumber}, ${isTaxed ? "with tax" : "without tax"}`,
  SelfBillingEnded: () => "Ended self-billing invoices",
  AffiliateStopped: () => "Stopped the affiliate",
  AffiliateResumed: () => "Resumed the affiliate",
  PayoutRequested: ({ account, amount, kind }) =>
    `Requested a payout of ${format.money(amount)} to bank account ${account.ending} (${vocabulary.payoutSource[kind]})`,
  PayoutWithdrawn: ({ amount }) => `Cancelled the request for a payout of ${format.money(amount)}`,
  CreditSentBack: ({ amount, invoice: number, note }) =>
    `Requested a refund of ${format.money(amount)} from credit note ${note} for invoice ${number}`,
  CreditNotSentBack: ({ amount, invoice: number, note }) =>
    `Refund of ${format.money(amount)} from credit note ${note} for invoice ${number} rejected`,
  PayoutDeclined: ({ amount, reason }) => `Declined a payout of ${format.money(amount)}: ${reason}`,
  CommissionPaid: ({ amount }) => `Paid out ${format.money(amount)} of commission as credit`,
  CommissionApproved: ({ amount }) => `Approved ${format.money(amount)} of commission`,
  CommissionReversed: ({ amount }) => `Reversed ${format.money(amount)} of commission`,
  CommissionSettled: ({ amount, reference }) =>
    `Recorded the payout of ${format.money(amount)} of commission (${reference})`,
  BillableAdded: ({ billable }) => `Added the billable item “${billable}”`,
  BillableEdited: ({ billable, cost }) =>
    cost === null
      ? `Changed the billable item “${billable}”`
      : `Changed the billable item “${billable}”: ${format.money(cost.before)} → ${format.money(cost.after)}`,
  BillableStopped: ({ billable }) => `Stopped the billable item “${billable}”`,
  BillableDeleted: ({ billable }) => `Deleted the billable item “${billable}”`,
  ExpenseAdded: ({ amount, expense, supplier }) =>
    `Added the expense “${expense}” at ${supplier}: ${format.money(amount)}`,
  ExpenseEdited: ({ amount, expense, supplier }) =>
    `Changed the expense “${expense}” at ${supplier}: ${format.money(amount)}`,
  ExpenseDeleted: ({ amount, expense, supplier }) =>
    `Deleted the expense “${expense}” at ${supplier}: ${format.money(amount)}`,
  ExpenseFileAdded: ({ expense, file }) => `Added ${file} to the expense “${expense}”`,
  ExpenseFileRemoved: ({ expense, file }) => `Deleted ${file} from the expense “${expense}”`,
  QuoteDelivered: ({ quote }) => `Sent quote ${quote}`,
  QuoteMade: ({ quote, recipient, until }) =>
    recipient === null
      ? `Created quote ${quote} for the account owner, valid until ${format.day(until)}`
      : `Sent quote ${quote} to ${recipient}, valid until ${format.day(until)}`,
  QuoteTaken: ({ quote }) => `Moved quote ${quote} into the account`,
  QuoteMessaged: ({ quote }) => `Wrote about quote ${quote}`,
  QuoteChangeRequested: ({ quote }) => `Requested a change of quote ${quote}`,
  QuoteRenewalRequested: ({ quote }) => `Requested quote ${quote} again`,
  QuoteAccepted: ({ quote, invoice: number }) => `Accepted quote ${quote}, invoice ${number}`,
  QuoteOpened: ({ quote }) => `Opened quote ${quote}`,
  QuoteDeclined: ({ quote }) => `Declined quote ${quote}`,
  CampaignMoved: ({ name, status }) => `Campaign “${name}”: ${vocabulary.campaignStatus[status]}`,
  QuoteHeld: ({ quote }) => `Put quote ${quote} on hold`,
  QuoteWithdrawn: ({ quote }) => `Withdrew quote ${quote}`,
  ProjectCreated: ({ project }) => `Created the project “${project}”`,
  ProjectEdited: ({ changes, project }) =>
    different(inWords, `Edited the project “${project}”`, ({ field }) => vocabulary.projectField[field], changes),
  ProjectDeleted: ({ project }) => `Deleted the project “${project}”`,
  TaskAdded: ({ project, projectTask: task }) => `Added the task “${task}” to the project “${project}”`,
  TaskEdited: ({ project, projectTask: task }) => `Edited the task “${task}” in the project “${project}”`,
  TaskDone: ({ project, projectTask: task }) => `Marked the task “${task}” in the project “${project}” as done`,
  TaskReopened: ({ project, projectTask: task }) => `Marked the task “${task}” in the project “${project}” as not done`,
  TaskRemoved: ({ project, projectTask: task }) => `Deleted the task “${task}” of the project “${project}”`,
  TasksArranged: ({ project }) => `Reordered the tasks of the project “${project}”`,
  TaskListTaken: ({ list, project }) => `Added the tasks of the list “${list}” to the project “${project}”`,
  TimerStarted: ({ project }) => `Started a timer in the project “${project}”`,
  TimerStopped: ({ minutes, project }) =>
    `Stopped a timer in the project “${project}” after ${format.minutes(minutes)}`,
  TimeEntered: ({ minutes, project }) => `Entered ${format.minutes(minutes)} of work in the project “${project}”`,
  TimeEdited: ({ project }) => `Edited time worked in the project “${project}”`,
  TimeRemoved: ({ project }) => `Deleted time worked in the project “${project}”`,
  TimeBilled: ({ amount, minutes, project }) =>
    `Billed ${format.minutes(minutes)} of work in the project “${project}” for ${format.money(amount)}`,
  ProjectFileAdded: ({ file, project }) => `Added ${file} to the project “${project}”`,
  ProjectFileRemoved: ({ file, project }) => `Deleted ${file} from the project “${project}”`,
  ProjectNoted: ({ project }) => `Wrote to staff in the project “${project}”`,
  ProjectMessaged: ({ project }) => `Wrote to the customer in the project “${project}”`,
  ProjectAnswered: ({ project }) => `Wrote in the project “${project}”`,
  TaskConfirmed: ({ project, projectTask: task }) => `Confirmed the task “${task}” in the project “${project}”`,
  TaskReturned: ({ project, projectTask: task }) => `Returned the task “${task}” in the project “${project}”`,
  ProjectTicketLinked: ({ project, ticket }) => `Linked ticket ${ticket} to the project “${project}”`,
  ProjectTicketUnlinked: ({ project, ticket }) => `Unlinked ticket ${ticket} from the project “${project}”`,
  ProjectInvoiceLinked: ({ invoice: number, project }) => `Linked invoice ${number} to the project “${project}”`,
  ProjectInvoiceUnlinked: ({ invoice: number, project }) => `Unlinked invoice ${number} from the project “${project}”`,
  MessageSent: ({ subject, customers }) =>
    `Sent the message “${subject}” to ${plural(format.count(customers), {
      one: `${format.number(customers)} customer`,
      other: `${format.number(customers)} customers`,
    })}`,
  MessageTakenBack: ({ subject }) => `Cancelled the message “${subject}” before it was sent`,
  TicketOpened: ({ ticket }) => `Opened ticket ${ticket}`,
  TicketReplied: ({ ticket }) => `Replied to ticket ${ticket}`,
  TicketNoted: ({ ticket }) => `Added an internal note to ticket ${ticket}`,
  TicketMailAdmitted: ({ sender, ticket }) => `Accepted an email from ${sender} in ticket ${ticket}`,
  TicketMailDismissed: ({ sender, ticket }) => `Declined an email from ${sender} in ticket ${ticket}`,
  TicketEdited: ({ ticket, changes }) =>
    different(inWords, `Edited ticket ${ticket}`, ({ field }) => vocabulary.ticketField[field], changes),
  TicketFieldsChanged: ({ fields, ticket }) =>
    `Changed ${format.list(Array.map(fields, (name) => `“${name}”`))} in ticket ${ticket}`,
  TicketFieldPasswordShown: ({ field, ticket }) => `Looked up the password under “${field}” in ticket ${ticket}`,
  TicketDeleted: ({ ticket }) => `Deleted ticket ${ticket}`,
  TicketsMerged: ({ ticket, merged }) => `Merged ${format.list(merged)} into ticket ${ticket}`,
  TicketsSeparated: ({ ticket, other }) => `Separated ticket ${ticket} from ${other}`,
  TicketSplit: ({ ticket, into }) => `Moved messages of ticket ${ticket} to the new ticket ${into}`,
  TicketRedacted: ({ ticket }) => `Blacked out words in ticket ${ticket}`,
  TicketMessageDeleted: ({ ticket }) => `Deleted a message in ticket ${ticket}`,
  TicketRuled: ({ rule, ticket }) => `Applied the rule “${rule}” to ticket ${ticket}`,
  TicketReplyDue: ({ ticket }) => `Reminded staff that a reply to ticket ${ticket} is due`,
  TicketPlanned: ({ ticket }) => `Scheduled an action for ticket ${ticket}`,
  TicketPlanSettled: ({ state, ticket }) =>
    ({
      done: `Carried out the scheduled action for ticket ${ticket}`,
      dropped: `Cancelled the scheduled action for ticket ${ticket}`,
      unmet: `Did not carry out the scheduled action for ticket ${ticket}: conditions not met`,
      failed: `Scheduled action for ticket ${ticket} failed`,
    })[state],
  TicketJudged: ({ ticket }) => `Rated the support in ticket ${ticket}`,
  TicketLinkSent: ({ ticket }) => `Sent a new link to ticket ${ticket}`,
  TicketsClaimed: ({ tickets }) => `Added earlier tickets to the account: ${format.list(tickets)}`,
  TicketClosed: ({ ticket }) => `Closed ticket ${ticket}`,
  TicketReopened: ({ ticket }) => `Reopened ticket ${ticket}`,
  AccountCreated: ({ signUp }) =>
    signUp === undefined ? "Created the account" : `Created the account (${signedUpWith(format, signUp)})`,
  AccountClosed: () => "Closed the account",
  ClosurePlanned: ({ closesOn, erasesOn }) =>
    erasesOn === null
      ? `Set the account to close on ${format.day(closesOn)}`
      : `Set the account to close on ${format.day(closesOn)}; data erased on ${format.day(erasesOn)}`,
  ClosureWithdrawn: () => "Cancelled the closing of the account",
  DataRequested: ({ dueOn, kind }) =>
    `Requested: ${vocabulary.dataRequestKind[kind]}; answer due by ${format.day(dueOn)}`,
  DataRequestWithdrawn: ({ kind }) => `Cancelled the request: ${vocabulary.dataRequestKind[kind]}`,
  DataRequestAnswered: ({ isGranted, kind }) =>
    `${isGranted ? "Answered the request" : "Declined the request"}: ${vocabulary.dataRequestKind[kind]}`,
  DataRequestPostponed: ({ kind, until }) =>
    `Postponed the request to ${format.day(until)}: ${vocabulary.dataRequestKind[kind]}`,
  ErasurePlanned: ({ day }) =>
    day === null ? "Removed the date for erasing the customer" : `Set the customer to be erased on ${format.day(day)}`,
  CustomerErased: () => "Erased the customer; accounting records kept",
  CustomersMerged: ({ from }) => `Merged account ${from} into this one`,
  CustomersSplit: ({ from }) => `Split from account ${from} again`,
  DuplicateIgnored: () => "Marked as not the same customer as another account",
  DuplicateRestored: () => "Listed as a possible duplicate of another account again",
  AccountMarked: ({ status }) =>
    ({ active: "Marked the customer as active", inactive: "Marked the customer as inactive" })[status],
  AccountEntered: () => "Switched to this account",
  AccountJoined: () => "Accepted the invitation to the account",
  AccountLeft: () => "Left the account",
  InvitationDeclined: ({ name }) => `Invitation declined: ${name}`,
  InvitationWanted: ({ name }) => `New invitation requested: ${name}`,
  PermissionsRequested: ({ name, permissions }) => `${name} requested permissions: ${allowed(format, permissions)}`,
  PermissionsGranted: ({ name, permissions, until }) =>
    until === null
      ? `Granted ${name} permissions: ${allowed(format, permissions)}`
      : `Granted ${name} permissions until ${format.instant(until)}: ${allowed(format, permissions)}`,
  PermissionsDeclined: ({ name }) => `Declined permissions for ${name}`,
  PermissionsEnded: ({ name }) => `Ended temporary permissions of ${name}`,
  AccountOffered: ({ name, until }) => `Offered the account to ${name}, until ${format.day(until)}`,
  OfferWithdrawn: ({ name }) => `Withdrew the offer of the account to ${name}`,
  OfferDeclined: ({ name }) => `Offer of the account declined: ${name}`,
  OwnerChanged: ({ owner }) => `Handed the account over to ${owner}`,
  ProfileChanged: ({ changes }) =>
    different(inWords, "Changed the account details", ({ field }) => vocabulary.profileField[field], changes),
  TermChanged: ({ on, term }) =>
    on ? `Agreed: ${vocabulary.term[term]}` : `No longer agreed: ${vocabulary.term[term]}`,
  GroupChanged: ({ group }) =>
    group === null ? "Removed from the customer group" : `Added to the customer group ${group}`,
  FieldPasswordShown: ({ field }) => `Looked up the password under “${field}”`,
  PayerChanged: ({ payer }) =>
    payer === null ? "Invoices in the name of the customer again" : `Invoices in the name of ${payer}`,
  MailsChosen: () => "Changed which emails are received",
  CreditUseChosen: ({ isAutomatic }) =>
    isAutomatic ? "Credit is used for new invoices" : "Credit is no longer used for new invoices",
  ReceivingChosen: () => "Changed the delivery of invoices",
  ConsentGiven: ({ choice, words }) => {
    const said = choice === "all" ? "Agreed to news and offers" : "Agreed to news and offers once per quarter";
    return words === null ? said : `${said}: “${words}”`;
  },
  ConsentWithdrawn: ({ list }) =>
    list === undefined
      ? "Withdrew consent to news and offers"
      : `Withdrew consent to news and offers by unsubscribing from ${list}`,
  MailingListOrdered: ({ list }) => `Started a comparison of customers with ${list}`,
  EmailChanged: ({ email }) => `Changed the email address to ${email}`,
  EmailChangeRequested: ({ email }) => `Requested to change the email address to ${email}`,
  EmailRestored: ({ email }) => `Restored the email address ${email}`,
  EmailVerified: () => "Confirmed the email address",
  TaxIdConfirmed: ({ taxId }) => `Number ${taxId} confirmed by the tax authority`,
  TaxIdUnknown: ({ taxId }) => `Number ${taxId} unknown to the tax authority`,
  PasswordChanged: () => "Changed the password",
  PasswordRemoved: () => "Removed the password",
  MailCodesAllowed: () => "Turned on email codes for signing in",
  MailCodesForbidden: () => "Turned off email codes for signing in",
  SignInNoticesChosen: ({ notices }) => `Changed the sign-in notifications: ${noticed(format, notices)}`,
  PersonConfirmed: () => "Confirmed identity again",
  PasswordResetRequested: () => "Requested a password reset",
  TotpEnabled: () => "Set up an authenticator",
  TotpDisabled: () => "Removed the authenticator",
  PasskeyAdded: ({ name }) => `Added the passkey ${name}`,
  PasskeyRemoved: ({ name }) => `Deleted the passkey ${name}`,
  SecondStepAdded: ({ name }) => `Added the second step ${name}`,
  SecondStepRemoved: ({ name }) => `Deleted the second step ${name}`,
  RecoveryCodesRenewed: () => "Created new recovery codes",
  RecoveryCodeUsed: () => "Used a recovery code",
  SecondStepsRemoved: () => "Removed two-step sign-in",
  LetIn: ({ device: from }) => `Approved a sign-in from another device: ${device(from)}`,
  LetInRefused: ({ device: from }) => `Rejected a sign-in: ${device(from)}`,
  SecondStepsEnding: ({ reason }) => `Scheduled the end of two-step sign-in: ${reason}`,
  SecondStepsKept: () => "Kept two-step sign-in",
  SignedIn: ({ device: from, ways }) => `Signed in: ${device(from)}${signedInWith(format, ways)}`,
  SignInFailed: ({ device: from, guessed }) => `Failed to sign in: ${device(from)} (${vocabulary.guessed[guessed]})`,
  SessionsEnded: ({ name, sessions }) =>
    `Signed ${name} out of ${plural(format.count(sessions), { one: `${format.number(sessions)} session`, other: `${format.number(sessions)} sessions` })}`,
  EntryLinkMade: ({ name }) => `Created a sign-in link for ${name}`,
  PhonePinMade: () => "Created a phone PIN",
  IdentityConnected: ({ name }) => `Connected an account at ${name}`,
  IdentityDisconnected: ({ name }) => `Disconnected the account at ${name}`,
  ApplicationAllowed: ({ name }) => `Allowed the application ${name}`,
  ApplicationWithdrawn: ({ name }) => `Revoked the access of ${name}`,
  ApplicationSecretRenewed: ({ name }) => `Renewed the secret of ${name}`,
  ApiKeyReplaced: (replaced) => keyReplaced(format, "API key", replaced),
  AccountKeyReplaced: (replaced) => keyReplaced(format, "account API key", replaced),
  SecretReplaced: ({ name, secret }) => `Replaced “${secret}” of ${name}`,
  SigningKeyReplaced: () => "Replaced the signing key for applications",
  CalendarShared: () => "Created an iCal address for the calendar",
  CalendarUnshared: () => "Revoked the iCal address of the calendar",
  ColleagueLeft: ({ name }) => `Locked the account of ${name}`,
  SiteClosingPlanned: ({ endsAt, startsAt }) =>
    endsAt === null
      ? `Scheduled the closing of the pages from ${format.instant(startsAt)}`
      : `Scheduled the closing of the pages: ${format.instants({ from: startsAt, until: endsAt })}`,
  SiteClosingDropped: ({ startsAt }) => `Cancelled the closing of the pages scheduled for ${format.instant(startsAt)}`,
  SiteOpened: () => "Opened the pages for customers",
  ColleagueLeaving: ({ at, name }) => `Scheduled the locking of the account of ${name} on ${format.instant(at)}`,
  ColleagueStays: ({ name }) => `Cancelled the locking of the account of ${name}`,
  ColleagueReturned: ({ name }) => `Unlocked the account of ${name}`,
  ColleagueArrived: ({ role, service }) => `First sign-in with ${service}, with the role ${role}`,
  RoleGivenByService: ({ role, service }) => `Role ${role} from ${service}`,
  EmergencyAccountSet: ({ name, on }) =>
    on ? `Made ${name} an emergency account` : `Ended ${name} as an emergency account`,
  AccessRequested: () => "Requested more permissions",
  AccessDeclined: ({ name }) => `Declined the permission request of ${name}`,
  LookedAsRole: ({ name }) => `Viewed the pages as the role ${name}`,
  PhonePinCompared: ({ isRight }) => (isRight ? "Phone PIN correct" : "Phone PIN wrong"),
  PhoneCodeSent: () => "Sent a code for a phone call",
  PhoneCodeCompared: ({ isRight }) => (isRight ? "Code for a phone call correct" : "Code for a phone call wrong"),
  EntryLinksAllowed: ({ on }) => (on ? "Allowed sign-in links" : "Disallowed sign-in links"),
  SignInServiceSwitched: ({ on, service }) =>
    on ? `Offered sign-in with ${service}` : `Stopped offering sign-in with ${service}`,
  MailsSwitched: ({ on }) => (on ? "Resumed all emails" : "Stopped all emails"),
  MailReturned: ({ reason, recipient }) => `Email to ${recipient} bounced: ${reason}`,
  VisitorBlocked: ({ network }) => `Staff sign-in from ${network} blocked for a while: too many failed attempts`,
  ErrandBegun: ({ as, mayChange, minutes, reason }) => {
    const errand = `Opened the account as ${as} for ${format.minutes(minutes)}, ${mayChange ? "with changes" : "read-only"}`;
    return reason === "" ? errand : `${errand}: ${reason}`;
  },
  TodoAdded: ({ todo }) => `Added the to-do “${todo}”`,
  TodoEdited: ({ todo }) => `Edited the to-do “${todo}”`,
  TodoHanded: ({ from, to, todo }) => {
    if (to === null)
      return from === null ? `Left the to-do “${todo}” unassigned` : `Unassigned the to-do “${todo}” from ${from.name}`;
    return from === null
      ? `Assigned the to-do “${todo}” to ${to.name}`
      : `Reassigned the to-do “${todo}” from ${from.name} to ${to.name}`;
  },
  TodoDone: ({ todo }) => `Marked the to-do “${todo}” as done`,
  TodoReopened: ({ todo }) => `Marked the to-do “${todo}” as not done`,
  TodoStepHanded: ({ from, step, to, todo }) => {
    if (to === null) return `Left the step “${step}” of the to-do “${todo}” to whoever does the rest`;
    return from === null
      ? `Assigned the step “${step}” of the to-do “${todo}” to ${to.name}`
      : `Reassigned the step “${step}” of the to-do “${todo}” from ${from.name} to ${to.name}`;
  },
  TodoStepDone: ({ step, todo }) => `Marked the step “${step}” of the to-do “${todo}” as done`,
  TodoStepReopened: ({ step, todo }) => `Marked the step “${step}” of the to-do “${todo}” as not done`,
  TodoRemoved: ({ todo }) => `Deleted the to-do “${todo}”`,
  RecordSaved: ({ record, name }) => `Saved ${records[record]} ${name}`,
  IssueTold: ({ name, status }) => `Network issue “${name}”: ${vocabulary.issueStatus[status]}`,
  PageAdded: ({ name }) => `Added page “${name}”`,
  PagePublished: ({ name, number }) => `Version ${number} of page “${name}” published`,
  PageWithdrawn: ({ name }) => `Page “${name}” withdrawn`,
  VersionReleased: ({ name, number }) =>
    number === null ? `New version of “${name}”` : `Version ${number} of “${name}” published`,
  VersionWithdrawn: ({ name, number }) =>
    number === null ? `Version of “${name}” withdrawn` : `Version ${number} of “${name}” withdrawn`,
  VersionOffered: ({ name, number }) =>
    number === null ? `Version of “${name}” offered again` : `Version ${number} of “${name}” offered again`,
  IssueCompensated: ({ customers, name, share }) =>
    `Credit of ${format.rate(share)} of the monthly price for network issue “${name}”, customers: ${format.number(customers)}`,
  FollowingChanged: () => "Changed the notifications about the network",
  NameWatched: ({ domain }) => `Started watching the domain ${format.host(domain)}`,
  NameUnwatched: ({ domain }) => `Stopped watching the domain ${format.host(domain)}`,
  WatchedNameFree: ({ domain }) => `The watched domain ${format.host(domain)} is available`,
  StockAwaited: ({ name, quantity }) => `Joined the waiting list: ${format.number(quantity)}\u00a0× ${name}`,
  StockForgone: ({ name }) => `Left the waiting list: ${name}`,
  StockKept: ({ name, quantity, until }) =>
    `Reserved for the waiting list until ${format.instant(until)}: ${format.number(quantity)}\u00a0× ${name}`,
  StockReleased: ({ name, quantity }) =>
    `Reservation for the waiting list ended: ${format.number(quantity)}\u00a0× ${name}`,
  IssueFollowed: ({ name }) => `Subscribed to the network issue “${name}”`,
  IssueUnfollowed: ({ name }) => `Unsubscribed from the network issue “${name}”`,
  FollowerAdded: () => "Network status followed by a visitor",
  FollowerRemoved: () => "Network status no longer followed by a visitor",
  ServerSilent: ({ checks, name }) => `Server ${name} not available: ${asked(format, checks)}`,
  ServerAnswering: ({ checks, name }) => `Server ${name} available again: ${asked(format, checks)}`,
  ServerEntered: ({ name }) => `Signed in to the panel of server ${name}`,
  CertificateTrusted: ({ fingerprint, name }) => `Trusted the certificate ${fingerprint} of server ${name}`,
  RecordDeleted: ({ record, name }) => `Deleted ${records[record]} ${name}`,
  TextReworded: ({ language, text }) => `Changed a page text (${endonymOf(language)}): ${text}`,
  ArticleSaved: ({ name }) => `Saved help article “${name}”`,
  ArticleWritten: ({ language, name }) => `Wrote help article “${name}” (${endonymOf(language)})`,
  ArticlePublished: ({ languages, name }) =>
    `Published help article “${name}” (${format.list(Array.map(languages, (language) => endonymOf(language)))})`,
  TranslationRemoved: ({ language, name }) =>
    `Deleted a translation of help article “${name}” (${endonymOf(language)})`,
  RecordsArranged: ({ record }) => `Changed the sort order: ${records[record]}`,
  PromotionCodesMade: ({ prefix, count }) =>
    `Created ${plural(format.count(count), { one: `${format.number(count)} promotion code`, other: `${format.number(count)} promotion codes` })} starting with ${prefix}`,
  ProductTried: ({ name, server }) => `Tested the setup of ${name} on ${server}`,
  CostsChanged: ({ registrar, extensions }) =>
    `Costs of ${plural(format.count(extensions), { one: `${format.number(extensions)} extension`, other: `${format.number(extensions)} extensions` })} changed at ${registrar}`,
  PricesAdopted: ({ extensions }) =>
    `Set the prices of ${plural(format.count(extensions), { one: `${format.number(extensions)} extension`, other: `${format.number(extensions)} extensions` })} based on their costs`,
  ExtensionsChanged: ({ extensions }) =>
    `Changed ${plural(format.count(extensions), { one: `${format.number(extensions)} domain extension`, other: `${format.number(extensions)} domain extensions` })}`,
  UnionRulesAdded: ({ rules }) =>
    `Added ${plural(format.count(rules), { one: `${format.number(rules)} tax rule`, other: `${format.number(rules)} tax rules` })} for the European Union`,
  ExchangeRatesTaken: ({ day, pricesFollowed }) =>
    pricesFollowed
      ? `Applied the published exchange rates of ${format.day(day)}; prices adjusted`
      : `Applied the published exchange rates of ${format.day(day)}`,
  TaxRateChanged: ({ before, country, rate }) =>
    `Tax rate of ${format.country(country)} changed from ${format.rate(before)} to ${format.rate(rate)}`,
  JobFailed: ({ task, subject }) => `Failed job: ${vocabulary.task[task]}${subject === "" ? "" : ` (${subject})`}`,
  JobRetried: ({ task, subject }) => `Retried a failed job: ${vocabulary.task[task]} (${subject})`,
  WorkAssigned: ({ from, kind, subject, to }) => {
    const work = `${vocabulary.queueKind[kind]} (${subject})`;
    if (to === null)
      return from === null ? `Left work unassigned: ${work}` : `Unassigned work from ${from.name}: ${work}`;
    return from === null
      ? `Assigned work to ${to.name}: ${work}`
      : `Reassigned work from ${from.name} to ${to.name}: ${work}`;
  },
  WorkScheduled: ({ dueOn, kind, subject }) =>
    dueOn === null
      ? `Removed the due date of work: ${vocabulary.queueKind[kind]} (${subject})`
      : `Set the due date of work to ${format.day(dueOn)}: ${vocabulary.queueKind[kind]} (${subject})`,
  JobDismissed: ({ task, subject }) => `Dismissed a failed job: ${vocabulary.task[task]} (${subject})`,
  TaskPostponed: ({ name, note, task, until }) => {
    const what = `${vocabulary.scheduledTask[task]}, ${name}${note === "" ? "" : ` – ${note}`}`;
    return until === null ? `Skipped once: ${what}` : `Postponed until ${format.day(until)}: ${what}`;
  },
  DailyWorkOrdered: ({ tasks }) =>
    tasks === null
      ? "Started the daily work manually"
      : `Started tasks of the daily work manually: ${dailyTasks(format, tasks)}`,
  HookTested: ({ hook }) => `Sent a test through the notification ${hook}`,
  ExportDownloaded: ({ name }) => `Downloaded the export “${name}”`,
  ReportDownloaded: ({ report }) => `Downloaded the report “${report}”`,
  ListExported: ({ kind }) => `Exported a list: ${vocabulary.takenList[kind]}`,
  ReportsSent: ({ reports }) => `Sent reports: ${reports}`,
  BooksHandedOver: ({ entries, month }) =>
    `Handed over the books of ${format.month(month)}: ${plural(format.count(entries), { one: `${format.number(entries)} entry`, other: `${format.number(entries)} entries` })}`,
  BooksTakenBack: ({ month }) => `Undid a handover of the books of ${format.month(month)}`,
  TaxReturnFiled: ({ name, span }) => `Marked as filed: ${name}, ${format.span(span)}`,
  TaxFilingTakenBack: ({ name, span }) => `No longer marked as filed: ${name}, ${format.span(span)}`,
  DailyWorkDone: ({ failures, tasks }) => {
    const failed = plural(format.count(failures), {
      one: `${format.number(failures)} failure`,
      other: `${format.number(failures)} failures`,
    });
    if (tasks === null) return failures === 0 ? "Finished the daily work" : `Finished the daily work with ${failed}`;
    return failures === 0
      ? `Finished tasks of the daily work: ${dailyTasks(format, tasks)}`
      : `Finished tasks of the daily work with ${failed}: ${dailyTasks(format, tasks)}`;
  },
  HostedLooksOrdered: ({ names }) =>
    `Requested a new check of ${plural(format.count(names), { one: `${format.number(names)} domain name`, other: `${format.number(names)} domain names` })}`,
  DomainSyncsOrdered: ({ domains }) =>
    `Requested a sync of ${plural(format.count(domains), { one: `${format.number(domains)} domain`, other: `${format.number(domains)} domains` })} with the registrars`,
  FileHomeChanged: ({ fileKind, store }) =>
    `Changed the file storage: ${vocabulary.fileKind[fileKind]} → ${store ?? "this server"}`,
  FilesMoved: ({ fileKind, files }) =>
    `Moved ${plural(format.count(files), { one: `${format.number(files)} file`, other: `${format.number(files)} files` })}: ${vocabulary.fileKind[fileKind]}`,
  SecretsResealed: ({ secrets }) =>
    `Encrypted ${plural(format.count(secrets), { one: `${format.number(secrets)} stored secret`, other: `${format.number(secrets)} stored secrets` })} with the new key`,
  FileHeld: ({ name, scan }) =>
    scan._tag === "TooLarge"
      ? `Virus check blocked the file ${name}, as it is too large for it`
      : scan.what === null
        ? `Virus check blocked the file ${name}`
        : `Virus check blocked the file ${name}: ${scan.what}`,
  FileReleased: ({ name }) => `Released the blocked file ${name}`,
  BackupsPlanned: ({ isSealed, keepDays, where }) => {
    const kept = plural(format.count(keepDays), {
      one: `${format.number(keepDays)} day`,
      other: `${format.number(keepDays)} days`,
    });
    return isSealed
      ? `Encrypted backups to ${where}, kept for ${kept}`
      : `Backups to ${where} without encryption, kept for ${kept}`;
  },
  BackupsStopped: () => "Turned off backups",
  BackupsSealed: ({ recipient }) => `Encrypted backups for the public key ${recipient}`,
  BackupSealProven: ({ recipient }) => `Confirmed the private key for ${recipient}`,
  BackupsUnsealed: () => "Turned off the encryption of backups",
  BackupKeyMade: () => "Created a new key for the backup server",
  BackupMade: ({ name, size }) => `Created the backup ${name} (${format.fileSize(size)})`,
  BackupTaken: ({ name }) => `Downloaded the backup ${name}`,
  ImportDone: ({ added, source }) =>
    `Imported ${plural(format.count(added), { one: `${format.number(added)} record`, other: `${format.number(added)} records` })} from ${source}`,
  WorkResumed: ({ madeAt }) => `Resumed the work after restoring the backup of ${format.instant(madeAt)}`,
  EventReported: ({ address, name, text }) =>
    `${name}${text === "" ? "" : `: ${text}`}${address === null ? "" : ` (${address})`}`,
  VersionChanged: ({ backup, from, to }) =>
    from === null
      ? `Updated the plugins of wsctl ${to}; backup before: ${backup}`
      : `Updated wsctl from ${from} to ${to}; backup before: ${backup}`,
  NoteAdded: ({ sticky }) => (sticky ? "Added a pinned note" : "Added a note"),
  NoteEdited: ({ sticky }) => (sticky ? "Edited a pinned note" : "Edited a note"),
  NoteRemoved: () => "Deleted a note",
  AccountFileAdded: ({ shared, title }) =>
    shared ? `Shared the file “${title}” with the customer` : `Added the file “${title}”`,
  AccountFileChanged: ({ shared, title }) =>
    shared
      ? `Edited the file “${title}”, visible to the customer`
      : `Edited the file “${title}”, visible to staff only`,
  AccountFileRemoved: ({ title }) => `Deleted the file “${title}”`,
  TicketFeeProposed: ({ amount, description, ticket }) =>
    `Proposed “${description}” for ${format.money(amount)} in ticket ${ticket}`,
  TicketFeeAccepted: ({ amount, description, ticket }) =>
    `Accepted “${description}” for ${format.money(amount)} in ticket ${ticket}`,
  TicketFeeDeclined: ({ amount, description, ticket }) =>
    `Declined “${description}” for ${format.money(amount)} in ticket ${ticket}`,
  TicketFeeWithdrawn: ({ amount, description, ticket }) =>
    `Withdrew “${description}” for ${format.money(amount)} in ticket ${ticket}`,
  ProjectAgreed: ({ amount, project }) => `Agreed on ${format.money(amount)} for the project “${project}”`,
  ProjectPriceBilled: ({ amount, project }) => `Billed the project “${project}” for ${format.money(amount)}`,
  TicketBilled: ({ amount, description, ticket }) =>
    `Billed ${format.money(amount)} for “${description}” in ticket ${ticket}`,
  TicketOrdered: ({ order, ticket }) => `Placed order ${order} from ticket ${ticket}`,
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
  admin: "administrator",
  affiliate: "affiliate",
  announcement: "announcement",
  apiKey: "API key",
  accountKey: "account API key",
  article: "article",
  block: "blocking rule",
  trustedNetwork: "network on the allow list",
  ipRange: "IP range",
  identity_provider: "sign-in service",
  botProtection: "bot protection",
  application: "application",
  accessPoint: "Peppol access point",
  rateSource: "source of exchange rates",
  relay: "email delivery service",
  assessor: "fraud check service",
  captcha: "captcha service",
  secondStep: "second-step service",
  bookkeeper: "accounting program",
  connector: "connector",
  decider: "set of rules",
  taxService: "tax service",
  invoiceSystem: "national invoice system",
  mailingList: "newsletter program",
  exporter: "format of accounting files",
  certificateSupplier: "certificate supplier",
  authority: "tax authority",
  staffNote: "note",
  calendarEvent: "event",
  campaign: "campaign",
  conditionSet: "saved conditions",
  cannedReply: "canned reply",
  category: "category",
  contact: "contact",
  currency: "currency",
  customer: "customer",
  customerGroup: "customer group",
  ownPage: "page",
  department: "department",
  dispatch: "regular report",
  deliveryServer: "SFTP server for reports",
  domain: "domain",
  followUp: "follow-up",
  extensionCategory: "extension category",
  field: "custom field",
  download: "download",
  export: "export",
  gateway: "payment provider",
  hook: "notification",
  mailAccount: "email account",
  mailFilter: "email filter",
  networkIssue: "network issue",
  optionGroup: "option group",
  order: "order",
  plugin: "plugin",
  picture: "picture",
  product: "product",
  productGroup: "product group",
  projectStatus: "project status",
  promotion: "promotion",
  quote: "quote",
  registrar: "registrar",
  role: "role",
  savedView: "view",
  server: "server",
  serverGroup: "server group",
  service: "service",
  store: "file store",
  settings: "settings",
  taskList: "task list",
  taxRule: "tax rule",
  taxClass: "tax class",
  taxReturn: "tax return",
  template: "email template",
  ticketRule: "ticket rule",
  ticketStatus: "ticket status",
  tld: "domain extension",
  trackingLink: "tracking link",
  formerAddress: "old link",
  bundle: "bundle",
  user: "person",
};

export const serverFields: Messages["serverFields"] = {
  firstPrefix: "Prefix of the first name server",
  secondPrefix: "Prefix of the second name server",
  prefixHint: "Only for name servers run on this server: ns1 → ns1.example.com",
};

export const installation: Messages["installation"] = {
  full: "Full access",
  support: "Support",
  billing: "Billing",
  onHold: "On hold",
  inProgress: "In progress",
  notSetUp: "wsctl is not set up yet; the link for setting it up is in the server log",
};

export const event: Messages["event"] = {
  customer: "Customer",
  subject: "Subject",
  department: "Department",
  assignee: "Assigned to",
  products: (count) => plural(count, { one: "Product", other: "Products" }),
  domain: "Domain",
  total: "Total",
  status: "Status",
  open: "Open in wsctl",
};

export const objection: Messages["objection"] = {
  fact: (name, value) => `${name}: ${value}`,
  subject: (number) => `Correction of invoice ${number}`,
  kind: "Type",
  expected: "Expected amount",
};

export const handWork: Messages["handWork"] = {
  note: "No panel; nothing changed on a server",
};
