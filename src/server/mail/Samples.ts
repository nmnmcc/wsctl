/** Made-up facts, with which staff see what a template makes of them. */
import { Array, DateTime, Effect, Redacted } from "effect";

import { Activity } from "#domain/Activity";
import { addDays, type CalendarDate } from "#domain/CalendarDate";
import { InvoiceId, ProjectId, ServerId, TransactionId } from "#domain/Ids";
import type { Purpose } from "#domain/Message";
import { Quantity } from "#domain/Metering";
import { write } from "#domain/Numbering";
import * as Rate from "#domain/Rate";
import { type common, type Variable, variablesOf } from "#domain/Templates";
import { activityText } from "#localization/ActivityText";

import * as BankTransfers from "../BankTransfers.ts";
import { standard } from "../Currencies.ts";
import { Office } from "../Operation.ts";
import * as OwnAccount from "../OwnAccount.ts";
import { priced } from "../SampleInvoices.ts";
import { signInPage } from "../Site.ts";
import type { Wording } from "../Wording.ts";
import { type FactsFor, itemsOf, listed, valuesOf } from "./Facts.ts";

export const ticketNumber = "ABCD2345";

/** Whoever sends the money themselves is not charged for it, so no mail says both. */
const sentByHand = { chargeOn: "", payMethod: "" } as const satisfies Partial<Record<Variable, string>>;

const noonIn = (today: CalendarDate, days: number) => DateTime.makeUnsafe(`${addDays(today, days)}T12:00:00Z`);

const serverId = ServerId.make("01941f29-7c00-7000-8000-000000000001");
const invoiceId = InvoiceId.make("01941f29-7c00-7000-8000-000000000002");
const transactionId = TransactionId.make("01941f29-7c00-7000-8000-000000000003");
const projectId = ProjectId.make("01941f29-7c00-7000-8000-000000000004");

type Usual = Effect.Success<ReturnType<typeof facts>>;

/** What has happened, and why, where a mail is about something else than most are that say so. */
const particular = (
  wording: Wording,
  today: CalendarDate,
  { invoice: { text: invoice }, link, project, provider: gateway, payment, server: name }: Usual,
): { readonly [Name in Purpose]?: Partial<Usual> } => {
  const { format, messages } = wording;
  const { mail, vocabulary } = messages;
  const tell = (activity: Activity) =>
    activityText({ ...wording, naming: { modules: {}, translate: wording.translate } }, activity);
  const { cases } = Activity;
  const correction = { reason: vocabulary.creditCause.correction };
  const deleted = { until: format.instantWithZone(noonIn(today, 60)) };
  return {
    // Most of them have nothing to say of that.
    VerifyEmail: { event: "" },
    OrderConfirmation: { event: "", unreserved: "", todo: mail.beforeTransfer.code("example.com") },
    PermissionsRequested: { reason: "" },
    PricesChanged: { reason: "" },
    ServiceEnding: { ...deleted, reason: "" },
    CancellationReceived: deleted,
    LastDayAhead: { ...deleted, change: link },
    ServiceEnded: deleted,
    DeletionAhead: deleted,
    ServiceDeletedSoon: deleted,
    DomainTransferFailed: { reason: "" },
    DomainTransferStopped: { reason: "" },
    StaffCancellation: { reason: "" },
    StaffQuoteMessage: { event: "", details: valuesOf([], messages) },
    PaymentFailed: { reason: vocabulary.failureCause.funds },
    CreditChanged: { reason: vocabulary.creditCause.goodwill },
    DataRequested: { event: vocabulary.dataRequestKind.erasure },
    DataRequestWithdrawn: { event: vocabulary.dataRequestKind.erasure },
    DataTold: deleted,
    ErasureDeclined: { reason: vocabulary.erasureGround.contract },
    DataRequestPostponed: { event: vocabulary.dataRequestKind.access },
    StaffDataRequest: { event: vocabulary.dataRequestKind.erasure },
    CreditNoteIssued: correction,
    DebitNoteIssued: correction,
    PayoutDeclined: correction,
    MailRefused: { reason: mail.refusal.empty },
    TaskAnswered: { event: vocabulary.taskAnswer.confirmed },
    StaffQuoteAnswered: { event: vocabulary.quoteStage.accepted },
    StaffAnswerUnsent: { reason: messages.rule.permission_lost },
    StaffProjectNews: { event: tell(cases.ProjectAnswered.make({ projectId, project })) },
    StaffFailure: { reason: mail.fault },
    StaffSummary: {
      details: valuesOf([{ label: vocabulary.dailyTask.invoice, value: format.number(24) }], messages),
    },
    StaffEvent: { event: tell(cases.InvoicePaid.make({ invoiceId, invoice })) },
    StaffDispute: { reason: vocabulary.disputeCause.unrecognized },
    StaffDisputeDecided: { event: mail.disputeOutcome.won },
    StaffRefundFailed: {
      event: tell(
        cases.RefundFailed.make({
          transactionId,
          gateway,
          payment,
          refund: "re_1024",
          reason: vocabulary.failureCause.closed,
        }),
      ),
    },
    StaffDelivery: {
      event: tell(cases.DeliveryChanged.make({ invoiceId, invoice, correction: null, state: "failed" })),
      reason: "",
    },
    StaffClearance: {
      event: tell(
        cases.DocumentCleared.make({ invoiceId, invoice, correction: null, system: "KSeF", state: "refused" }),
      ),
      reason: "450: P_15",
      dueBy: "",
    },
    StaffMailReturned: { reason: "550 5.1.1 User unknown" },
    StaffCampaignHalted: { event: project, reason: mail.undelivered(format.number(12), format.number(40)) },
    StaffServer: { event: tell(cases.ServerSilent.make({ serverId, name, checks: ["web"] })) },
  };
};

/** A fact for every variable but those that every message has. */
export const facts = Effect.fnUntraced(function* ({ format, messages }: Wording) {
  const { now, settings, today } = yield* Office;
  const { code, decimals } = yield* standard;
  const { href: link } = yield* signInPage;
  const account = yield* OwnAccount.receiving(null);
  const { renewal, sample } = messages.mail;
  const money = (whole: number) => format.money({ amount: priced(whole), currency: { code, decimals } });
  const { product } = sample;
  const domain = "example.com";
  const invoice = write(settings.invoiceNumbers, 1024, today);
  const balance = money(32);
  const dueOn = format.day(addDays(today, 14));
  const expiresOn = format.day(addDays(today, 365));
  const lines = [
    { description: product, amount: money(20) },
    { description: domain, amount: money(12) },
  ];
  return {
    amount: money(25),
    awaitedUntil: format.day(addDays(today, 14)),
    collectOn: format.day(addDays(today, 5)),
    creditorId: "DE98ZZZ09999999999",
    mandate: "K7Q2M4XW9T3B",
    at: format.instantWithZone(now),
    balance,
    closing: money(-8),
    commission: format.rate(Rate.Rate.make(20_000)),
    commissionFor: messages.vocabulary.commissionFor.every,
    code: "407118",
    actor: sample.customer,
    assignee: sample.customer,
    change: messages.mail.signInChange.password,
    changes: valuesOf(
      [{ label: messages.vocabulary.profileField.company, value: messages.mail.changed("–", sample.customer) }],
      messages,
    ),
    chargeOn: dueOn,
    count: format.number(3),
    credit: money(40),
    credited: money(8),
    customer: sample.customer,
    cycle: messages.vocabulary.cycle.monthly,
    day: format.day(today),
    details: valuesOf(
      [
        { label: messages.event.customer, value: sample.customer },
        { label: messages.event.products(format.count(1)), value: product },
      ],
      messages,
    ),
    device: messages.device({ browser: "Firefox", system: "Windows" }),
    document: messages.document.numbered(messages.vocabulary.documentKind.invoice, "2026-1024"),
    domain,
    domains: [{ domain, expiresOn, link }],
    daysLate: format.days(3),
    deposit: money(8),
    description: product,
    dueBy: format.instantWithZone(noonIn(today, 7)),
    dueOn,
    earlier: [{ actor: sample.customer, at: format.instantWithZone(now), message: sample.subject }],
    earned: money(15),
    email: "reader@example.com",
    ending: "4321",
    other: sample.customer,
    entries: [{ at: format.instantWithZone(now), subject: sample.subject, link }],
    holder: sample.customer,
    reference: "2026-1024",
    endsOn: format.day(addDays(today, 30)),
    event: sample.event,
    expiresOn,
    failures: format.number(2),
    file: "contract.pdf",
    heldBack: valuesOf([{ label: messages.vocabulary.dailyTask.suspend, value: format.number(12) }], messages),
    // Fields are the operator's own, so made-up ones would not fit any template.
    fields: {},
    holdings: listed([product, domain], format.list),
    included: format.quantity(Quantity.make(100_000)),
    invited: "reader@example.com",
    invoice: listed([invoice], format.list),
    invoices: [{ invoice, balance, dueOn, link }],
    ip: "192.0.2.10",
    issuedOn: format.day(today),
    limit: money(50),
    items: itemsOf(lines, messages),
    lines,
    link,
    maturing: money(15),
    member: sample.customer,
    message: sample.message,
    metric: messages.vocabulary.metric.traffic,
    names: "example.com",
    nameservers: listed(["ns1.example.net", "ns2.example.net"], Array.join("\n")),
    network: "203.0.113.10",
    note: write(settings.creditNoteNumbers ?? settings.invoiceNumbers, 1025, today),
    notice: format.number(1),
    opinion: link,
    order: "4820175536",
    origin: "203.0.113.10",
    owner: sample.customer,
    password: Redacted.make("Example-Password-1"),
    paidOn: format.day(today),
    paidOut: money(25),
    payMethod: "Visa •••• 4242",
    payable: money(10),
    payment: "pi_1024",
    period: format.span({ from: addDays(today, -30), until: today }),
    permissions: listed([messages.vocabulary.contactPermission.billing], format.list),
    price: money(20),
    product,
    project: sample.project,
    provider: "Stripe",
    quote: "Q-1024",
    reason: sample.reason,
    referred: format.number(3),
    renewableUntil: format.day(addDays(today, 395)),
    renewal: renewal.automatic(money(12)),
    renewsOn: format.day(addDays(today, 30)),
    report: messages.report.report.income.title,
    reports: [
      {
        report: messages.report.report.income.title,
        details: valuesOf([{ label: messages.report.column.net, value: money(320) }], messages),
        reason: "",
        link,
      },
    ],
    resumesOn: format.day(addDays(today, 10)),
    rest: money(24),
    restOn: format.day(addDays(today, 30)),
    role: messages.installation.support,
    rule: sample.rule,
    server: "server1.example.net",
    serviceFields: {},
    share: format.rate(Rate.Rate.make(Rate.whole * 0.8)),
    services: [{ product, domain, server: "server1.example.net", link }],
    status: sample.status,
    step: messages.vocabulary.task.create,
    steps: [
      { step: messages.vocabulary.task.create, assignee: sample.customer },
      { step: messages.vocabulary.task.register, assignee: "" },
    ],
    subject: sample.subject,
    supplier: sample.customer,
    suspendOn: format.day(addDays(today, 18)),
    task: messages.vocabulary.task.create,
    taxId: "DE123456789",
    ticket: ticketNumber,
    signInService: "Google",
    startsOn: format.day(addDays(today, 7)),
    time: messages.vocabulary.permissionTime.day,
    todo: messages.vocabulary.leftWork.register(domain),
    total: money(32),
    transfer: valuesOf(
      BankTransfers.rowsOf(
        {
          payee:
            account === null
              ? { holder: settings.companyName, number: "DE02120300000000202051", bank: "", bic: "BYLADEM1001" }
              : OwnAccount.payeeOf(account),
          reference: invoice,
        },
        { format, messages },
      ),
      messages,
    ),
    unpaid: balance,
    unreserved: messages.document.withdrawal.unreserved(domain),
    until: format.instantWithZone(noonIn(today, 1)),
    used: format.quantity(Quantity.make(80_000)),
    mailbox: "info@example.com",
    username: "example",
    license: "SHOP-7KQ4M-XW2PD-9RTHB-C6VNE",
    validUntil: format.day(addDays(today, 30)),
    version: "2.1",
    view: messages.vocabulary.invoiceStatus.unpaid,
    website: "example.com",
    withdrawal: messages.document.withdrawal.confirmed(messages.document.withdrawal.request),
  } satisfies FactsFor<Exclude<Variable, (typeof common)[number]>>;
});

/** The same for one kind of mail, with what is particular to it. */
export const factsFor = Effect.fnUntraced(function* (purpose: Purpose, wording: Wording) {
  const { today } = yield* Office;
  const all = yield* facts(wording);
  return {
    ...all,
    ...(Array.contains(variablesOf(purpose), "transfer") ? sentByHand : {}),
    ...particular(wording, today, all)[purpose],
  };
});
