/**
 * What each message is about, as it is at the moment when the message goes
 * out. What is gone, or is not so any more, is not found: nobody is reminded
 * of an invoice that is paid by now.
 */
import { Array, DateTime, Effect, Option, Predicate, Record, Redacted, String, Struct } from "effect";

import { accountName } from "#domain/Accounts";
import { Activity } from "#domain/Activity";
import * as Amount from "#domain/Amount";
import { addDays, CalendarDate, daysUntil, startOfMonth } from "#domain/CalendarDate";
import type { ServiceConditions } from "#domain/Conditions";
import { refundDays } from "#domain/ContractWithdrawals";
import { type Cycle, isRecurring } from "#domain/Cycle";
import type { DailyCount } from "#domain/DailyWork";
import { loadableUntil } from "#domain/DataRequests";
import type { Agreed } from "#domain/Discount";
import type { FindingSide } from "#domain/DomainFindings";
import { NotFound } from "#domain/Errors";
import { daysOf } from "#domain/Extensions";
import { heardIn } from "#domain/Hearing";
import { waitsUntil } from "#domain/Hold";
import type {
  ApiKeyId,
  ActivityId,
  CancelRequestId,
  CartId,
  ContractWithdrawalId,
  CorrectionId,
  CustomerId,
  DataRequestId,
  DisputeId,
  DomainId,
  InvoiceId,
  JointPaymentId,
  OrderId,
  PayableId,
  ProjectId,
  ProjectMessageId,
  QuoteId,
  QuoteMessageId,
  ServiceId,
  TemplateId,
  TicketFeeId,
  TicketId,
  TicketReplyId,
  TransactionId,
} from "#domain/Ids";
import { IssuedStatus } from "#domain/Invoices";
import type { Language } from "#domain/Language";
import {
  About as Matter,
  type GivenService,
  Message,
  needsOfMail,
  type Purpose,
  type Returned,
  type WordedName,
} from "#domain/Message";
import { Quantity } from "#domain/Metering";
import type { Currency, Money } from "#domain/Money";
import { WithdrawnStatus } from "#domain/Orders";
import type { PaidBy } from "#domain/Payments";
import { keyOf } from "#domain/Purchases";
import type { QuoteView } from "#domain/Quotes";
import * as Rate from "#domain/Rate";
import { needsOfHit } from "#domain/Search";
import { deletionOn } from "#domain/Services";
import type { CertificateName } from "#domain/SiteCertificates";
import { Suspension } from "#domain/Suspension";
import type { Taxable } from "#domain/Tax";
import * as Tax from "#domain/Tax";
import { confirmed, read as readTaxId } from "#domain/TaxId";
import { type MailAction, type VariableOf, usualDelivery } from "#domain/Templates";
import type { HostName } from "#domain/Text";
import { titleOf } from "#domain/Todos";
import { type InEach, languagesOf, type Translated } from "#domain/Translated";
import {
  type DomainStatus,
  type InvoiceStatus,
  LiveDomainStatus,
  LiveServiceStatus,
  type ReplyAuthor,
  RunningServiceStatus,
  ServiceStatus,
  SoldProductStatus,
} from "#domain/Vocabulary";
import { activityText } from "#localization/ActivityText";
import { permissionsIn } from "#localization/Allowed";
import { cellText, changeOf, moduleName, paidWith, paymentName } from "#localization/Cells";
import { counted, named as namedFor } from "#localization/Counted";
import { disputeReason } from "#localization/Disputed";
import { orderFacts, orderTitle, setupFacts } from "#localization/DomainOrders";
import { usedText } from "#localization/Measures";
import { changeName } from "#localization/Ordered";
import { priceWithTerm } from "#localization/Priced";
import { purchaseName } from "#localization/Purchases";
import { haltText, troubleText } from "#localization/Refusals";
import { describing, labelOf } from "#localization/Reports";
import { projectStatusName } from "#localization/Statuses";
import { shown } from "#localization/Sums";
import { todoTitle } from "#localization/TodoTitle";

import * as Affiliates from "../Affiliates.ts";
import * as Ahead from "../Ahead.ts";
import type { StoredFile } from "../Attachments.ts";
import * as BankTransfers from "../BankTransfers.ts";
import * as Books from "../Books.ts";
import { servicesMeant } from "../Conditions.ts";
import { policyOf } from "../Corrections.ts";
import * as CustomFields from "../CustomFields.ts";
import * as CycleChanges from "../CycleChanges.ts";
import * as DailyHistory from "../DailyHistory.ts";
import { Database } from "../database/Database.ts";
import type * as tables from "../database/schema/index.ts";
import * as Debits from "../Debits.ts";
import * as Dispatches from "../Dispatches.ts";
import * as DomainOrders from "../DomainOrders.ts";
import * as Domains from "../Domains.ts";
import * as DomainWork from "../DomainWork.ts";
import * as Endings from "../Endings.ts";
import * as Fees from "../Fees.ts";
import * as ForwardConsents from "../ForwardConsents.ts";
import * as GuestKeys from "../GuestKeys.ts";
import { tellingOf } from "../hooks/Telling.ts";
import * as Hosted from "../Hosted.ts";
import { termPrice, withIncluded } from "../IncludedDomains.ts";
import * as Invoices from "../Invoices.ts";
import { balanceOf, type Invoice, nameOf } from "../Ledger.ts";
import * as Licenses from "../Licenses.ts";
import * as Logs from "../Logs.ts";
import * as Metering from "../Metering.ts";
import * as Modules from "../Modules.ts";
import { asked, Office, ofAccount } from "../Operation.ts";
import * as Orders from "../Orders.ts";
import * as OwnAffiliate from "../OwnAffiliate.ts";
import * as OwnInvoices from "../OwnInvoices.ts";
import * as OwnNameservers from "../OwnNameservers.ts";
import { wayIn } from "../PanelChoices.ts";
import * as Payables from "../Payables.ts";
import * as Payments from "../Payments.ts";
import { withPlanned } from "../PlannedPrices.ts";
import * as PluginReports from "../PluginReports.ts";
import * as PriceChanges from "../PriceChanges.ts";
import * as Pricing from "../Pricing.ts";
import { ofPurchase, purchaseOf } from "../Purchases.ts";
import * as QuoteLinks from "../QuoteLinks.ts";
import * as Quotes from "../Quotes.ts";
import { itemName, itemTaxable, ofName, ofPayer, ofProduct, ofService, payerFrom } from "../Reference.ts";
import * as Regrouping from "../Regrouping.ts";
import { Vault } from "../security/Vault.ts";
import * as Services from "../Services.ts";
import { otherHolder } from "../SharedAccounts.ts";
import * as Site from "../Site.ts";
import { shared } from "../Support.ts";
import * as Taxes from "../Taxes.ts";
import * as WithdrawalRights from "../WithdrawalRights.ts";
import type { Wording } from "../Wording.ts";
import type { Reader } from "./AccountReaders.ts";
import type { Enclosure } from "./Enclosures.ts";
import {
  type Fact,
  type Facts,
  type FactsFor,
  hidden,
  itemsOf,
  type Listed,
  listed,
  textOf,
  valuesOf,
} from "./Facts.ts";
import { drawn, type Passage, passageOf } from "./Passage.ts";

export interface Ticket {
  readonly id: typeof tables.tickets.$inferSelect.id;
  readonly number: string;
  /** The message of it that the mail repeats, if it does. */
  readonly replyId: TicketReplyId | null;
  readonly department: Pick<typeof tables.departments.$inferSelect, "email" | "id">;
  readonly assigneeId: typeof tables.tickets.$inferSelect.assigneeId;
  /** Whoever opened it without an account. */
  readonly guest: { readonly name: string; readonly email: string } | null;
}

/** What a mail is made of: its words, who sends it to whom besides, and what goes along. */
export type Template = Pick<typeof tables.mailTemplates.$inferSelect, "delivery" | "drafts"> & {
  readonly id?: TemplateId;
  readonly files: ReadonlyArray<StoredFile>;
  /** The language for readers in whose language it has nothing, before that of the operator. */
  readonly substitute?: Language;
};

interface About<Told extends Facts> {
  readonly facts: (wording: Wording, reader: Reader) => Told;
  /** What is used for this occasion in place of the template of the message. */
  readonly template?: Template | undefined;
  readonly ticket?: Ticket;
  /** The colleague who speaks in it, and by whose name it comes. */
  readonly speaker?: string | undefined;
  /** What the button says, if it leads elsewhere this time than in other mails of its kind. */
  readonly action?: MailAction;
  /** What those read whom wsctl does not know, if not the language of the operator. */
  readonly language?: Language;
  /** The invoice whose document goes along to those who get the mails about invoices. */
  readonly invoiceId?: InvoiceId;
  /** Files that say what the mail says, and are made with it. */
  readonly enclosures?: ReadonlyArray<Enclosure>;
  /** Files that were kept before, beside those of the template. */
  readonly files?: ReadonlyArray<StoredFile>;
}
export type Subject = About<Facts>;

const money = (amount: Amount.Amount, { code, decimals }: Currency) => ({
  amount,
  currency: { code, decimals },
});

interface Line {
  readonly description: string;
  readonly amount: Amount.Amount;
}

/** Nothing is said of a sum that there is none of. */
const sumIn = ({ format }: Wording, sum: Money | undefined) =>
  sum === undefined || sum.amount === 0 ? "" : format.money(sum);

/** What something costs, line by line. Taxes are only among them if they come on top. */
const costOf = (
  lines: ReadonlyArray<Line>,
  taxes: ReadonlyArray<Tax.Charged>,
  isInclusive: boolean,
  currency: Currency,
  { format, messages }: Wording,
) => {
  const named = isInclusive ? [] : Array.map(taxes, ({ amount, name }) => ({ description: name, amount }));
  const written = Array.map([...lines, ...named], ({ amount, description }) => ({
    description,
    amount: format.money(money(amount, currency)),
  }));
  return { lines: written, items: itemsOf(written, messages) };
};

/** How many differences at registrars a mail tells. The page has all of them. */
const mostFindings = 50;

const costOfInvoice = (invoice: Omit<Invoice, "corrections">, currency: Currency, wording: Wording) => {
  const policy = policyOf(invoice);
  const taxes = Tax.charges(invoice, wording.translate);
  return costOf(shown(invoice, invoice.items, wording), taxes, policy.inclusive, currency, wording);
};

/** What a mail names invoices by, whether it is about one of them, several, or none after all. */
const namedInvoices = ({ format }: Wording, ...invoices: ReadonlyArray<Pick<Invoice, "id" | "number">>): Listed =>
  listed(invoices, (all) => format.list(Array.map(all, nameOf)));

/** On which day an unpaid invoice is charged by itself, and with what. Nothing if that does not happen. */
const chargeOf = Effect.fnUntraced(function* (
  invoice: Pick<Invoice, "customerId"> & Parameters<typeof Payments.chargeOf>[0],
) {
  const charge = yield* ofAccount(invoice.customerId)(Payments.chargeOf(invoice));
  return ({ format }: Wording) =>
    charge === null
      ? { chargeOn: "", payMethod: "" }
      : { chargeOn: format.day(charge.day), payMethod: charge.method.label };
});

/** The template whose words a mail has, if one was chosen. One that was deleted meanwhile leaves the words of the mail itself. */
const chosenTemplate = Effect.fnUntraced(function* (id: TemplateId | null) {
  const { read } = yield* Database;
  return id === null ? undefined : yield* read.query.mailTemplates.findFirst({ where: { id }, with: { files: true } });
});

/** Where the money for something goes, if it is the customer who sends it. */
const transferOf = Effect.fnUntraced(function* (id: PayableId, customerId: CustomerId) {
  const expected = yield* ofAccount(customerId)(BankTransfers.expected(id));
  const plain = yield* Site.plainReader;
  return (wording: Wording): { readonly transfer: Fact } => {
    if (Option.isNone(expected)) return { transfer: "" };
    const { messages, translate } = wording;
    const note = String.replace(/\s+/gu, " ")(plain(translate(expected.value.text)));
    const rows = BankTransfers.rowsOf(expected.value, wording);
    return {
      transfer: valuesOf(note === "" ? rows : [...rows, { label: messages.document.notes, value: note }], messages),
    };
  };
});

/** The day on which what was ordered with an invoice begins, if it waits for that. */
const startOf = Effect.fnUntraced(function* (invoiceId: InvoiceId) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const order = yield* read.query.orders.findFirst({
    where: { invoiceId },
    columns: WithdrawalRights.ofWait.columns,
    with: { services: { columns: { status: true } }, domains: { columns: { status: true } } },
  });
  const startsOn = order === undefined ? null : Orders.courseOf(order, settings).waitsUntil;
  return ({ format }: Wording) => ({ startsOn: startsOn === null ? "" : format.day(startsOn) });
});

/** When an invoice was paid, and with what. */
const paymentOf = Effect.fnUntraced(function* ({
  customerId,
  id,
  paidOn,
}: Pick<Invoice, "customerId" | "id" | "paidOn">) {
  const payments = yield* ofAccount(customerId)(OwnInvoices.paymentsOf(id));
  const modules = yield* Modules.namedOpenly;
  return (wording: Wording) => ({
    paidOn: paidOn === null ? "" : wording.format.day(paidOn),
    payMethod: paidWith(wording, { modules, translate: wording.translate }, payments),
  });
});

/** What debit notes added is on them. */
const withItems = { items: { where: { correctionId: { isNull: true } }, orderBy: { id: "asc" } } } as const;
const withMoney = { customer: { with: { money: true } } } as const;

/** A mail about an account and another one. */
const aboutOther = Effect.fnUntraced(function* ({
  customerId: id,
  email,
  other,
}: {
  readonly customerId: CustomerId;
  readonly email: string;
  readonly other: string;
}) {
  const { read } = yield* Database;
  const { name } = yield* asked(read.query.customers.findFirst({ where: { id } }));
  return { facts: () => ({ customer: name, other, email }) };
});

const aboutInvoice = (...statuses: ReadonlyArray<InvoiceStatus>) =>
  Effect.fnUntraced(function* ({ invoiceId: id }: { readonly invoiceId: InvoiceId }) {
    const { read } = yield* Database;
    const invoice = yield* asked(
      read.query.invoices.findFirst({
        where: { id, status: { in: [...statuses] } },
        with: { ...withItems, ...withMoney },
      }),
    );
    const currency = invoice.customer.money;
    const link = yield* Site.invoicePage(id);
    return {
      invoice,
      facts: (wording: Wording) => ({
        invoice: namedInvoices(wording, invoice),
        ...costOfInvoice(invoice, currency, wording),
        total: wording.format.money(money(invoice.status === "paid" ? invoice.payable : invoice.total, currency)),
        balance: wording.format.money(money(balanceOf(invoice), currency)),
        issuedOn: wording.format.day(invoice.issuedOn),
        dueOn: wording.format.day(invoice.dueOn),
        link: link.href,
      }),
    };
  });

/** An invoice that is to be paid, with what is charged for it by itself, or where the money goes. */
const aboutUnpaid = Effect.fnUntraced(function* (message: { readonly invoiceId: InvoiceId }) {
  const { facts, invoice } = yield* aboutInvoice("unpaid")(message);
  const charge = yield* chargeOf(invoice);
  const transfer = yield* transferOf(invoice.id, invoice.customerId);
  return { facts: (wording: Wording) => ({ ...facts(wording), ...charge(wording), ...transfer(wording) }) };
});

/**
 * The page on which the reader of a mail finds a quote. Whoever it was written for needs no account for that, but a link
 * that nobody else gets and that no log repeats. Others to whom it is sent have no page.
 */
const quotePageFor = Effect.fnUntraced(function* (id: QuoteId) {
  const { read } = yield* Database;
  const { prospect } = yield* asked(read.query.quotes.findFirst({ where: { id }, columns: { prospect: true } }));
  if (prospect === null) {
    const { href } = yield* Site.quotePage(id);
    return ({ customerId }: Reader): Fact => (customerId === null ? "" : href);
  }
  const { href } = yield* Site.sharedQuotePage(id, yield* QuoteLinks.tokenFor(id, prospect));
  return ({ address }: Reader): Fact => (address === prospect.email ? Redacted.make(href) : "");
});

/** A quote that its reader can accept. */
const aboutOpenQuote = Effect.fnUntraced(function* ({ quoteId: id }: { readonly quoteId: QuoteId }) {
  const { own: quote } = yield* Quotes.find(id);
  if (quote.stage !== "delivered") return yield* new NotFound();
  const linkFor = yield* quotePageFor(id);
  return {
    quote,
    facts: (wording: Wording, reader: Reader) => ({
      ...termsOf(quote, wording),
      validUntil: wording.format.day(quote.validUntil),
      link: linkFor(reader),
    }),
  };
});

const aboutQuoteMessage = Effect.fnUntraced(function* (id: QuoteMessageId) {
  const { read } = yield* Database;
  return yield* asked(
    read.query.quoteMessages.findFirst({
      where: { id },
      with: {
        admin: { columns: { name: true } },
        quote: {
          columns: { id: true, number: true, subject: true, prospect: true },
          with: { customer: { columns: { name: true } } },
        },
      },
    }),
  );
});

const aboutProjectMessage = Effect.fnUntraced(function* (id: ProjectMessageId) {
  const { read } = yield* Database;
  return yield* asked(
    read.query.projectMessages.findFirst({
      where: { id },
      with: { project: { columns: { id: true, title: true } }, admin: { columns: { name: true } } },
    }),
  );
});

/** What was handed over, as one reads it: the services as they are called, and the domains. */
const handedOver = Effect.fnUntraced(function* (
  services: ReadonlyArray<typeof GivenService.Type>,
  ids: ReadonlyArray<DomainId>,
) {
  const { read } = yield* Database;
  const domains = yield* read.query.domains.findMany({
    where: { id: { in: [...ids] } },
    columns: { name: true },
    orderBy: { id: "asc" },
  });
  if (services.length + domains.length === 0) return yield* new NotFound();
  return (wording: Wording) =>
    listed(
      [
        ...Array.map(services, ({ product, ...service }) => namedFor(wording, wording.translate(product), service)),
        ...Array.map(domains, ({ name }) => wording.format.host(name)),
      ],
      wording.format.list,
    );
});

/** What somebody has taken over, as it is now. */
const namesOf = Effect.fnUntraced(function* (holdings: {
  readonly services: ReadonlyArray<ServiceId>;
  readonly domains: ReadonlyArray<DomainId>;
}) {
  const { read } = yield* Database;
  const services = yield* read.query.services.findMany({
    ...ofService,
    columns: { ...ofService.columns, quantity: true },
    where: { id: { in: [...holdings.services] } },
    orderBy: { id: "asc" },
  });
  return yield* handedOver(
    Array.map(services, (service) => ({ product: itemName(service), ...Struct.pick(service, ["domain", "quantity"]) })),
    holdings.domains,
  );
});

/** Where a mail about services and domains leads: to the page of the only one, or else to that of all. */
const pageOfThings = Effect.fnUntraced(function* (
  services: ReadonlyArray<ServiceId>,
  domains: ReadonlyArray<HostName>,
) {
  if (services.length + domains.length > 1) return { link: (yield* Site.productsPage).href };
  const [service] = services;
  const [domain] = domains;
  if (service !== undefined) return { link: (yield* Site.servicePage(service)).href, action: "see_service" as const };
  if (domain !== undefined) return { link: (yield* Site.domainPage(domain)).href, action: "see_domain" as const };
  return yield* new NotFound();
});

const idsOf = <Id>(ids: ReadonlyArray<Id | null>) => Array.dedupe(Array.filter(ids, Predicate.isNotNull));

/** What an invoice is for, as far as it has a name of its own. */
const holdingsOn = Effect.fnUntraced(function* (
  items: ReadonlyArray<{ readonly domainId: DomainId | null; readonly serviceId: ServiceId | null }>,
) {
  return yield* namesOf({
    services: idsOf(Array.map(items, Struct.get("serviceId"))),
    domains: idsOf(Array.map(items, Struct.get("domainId"))),
  }).pipe(Effect.catchTag("NotFound", () => Effect.succeed(({ format }: Wording) => listed([], format.list))));
});

/** Money that staff have entered, and what became of it. What was struck out again is no news. */
const aboutMoney = Effect.fnUntraced(function* ({ transactionId: id }: { readonly transactionId: TransactionId }) {
  const { read } = yield* Database;
  const found = yield* asked(
    read.query.transactions.findFirst({
      where: { id, isStruck: false },
      with: {
        customer: { columns: { credit: true }, with: { money: true } },
        credit: { columns: { id: true } },
        allocations: { with: { invoice: true }, orderBy: { invoiceId: "asc" } },
      },
    }),
  );
  const { allocations, amount, credit: changes, customer, paidOn, reference } = found;
  const { href: link } = yield* Site.statementPage({ from: startOfMonth(paidOn), until: paidOn });
  const way = yield* wayOf(found);

  const open = Payables.balanceOf(
    Array.filter(Array.map(allocations, Struct.get("invoice")), ({ status }) => status === "unpaid"),
  );
  return {
    facts: (wording: Wording) => {
      const { format } = wording;
      return {
        balance: open > 0 ? format.money(money(open, customer.money)) : "",
        amount: format.money(money(amount < 0 ? Amount.negate(amount) : amount, customer.money)),
        day: format.day(paidOn),
        ...way(wording),
        reference,
        invoice: namedInvoices(wording, ...Array.map(allocations, Struct.get("invoice"))),
        credit: Array.isReadonlyArrayEmpty(changes) ? "" : format.money(money(customer.credit, customer.money)),
        link,
      };
    },
  };
});

const aboutPayable = Effect.fnUntraced(function* ({ payableId: id }: { readonly payableId: PayableId }) {
  const invoices = Array.filter(
    yield* Payables.invoicesOf(id, yield* Payables.ownerOf(id)),
    ({ status }) => status === "unpaid",
  );
  if (!Array.isReadonlyArrayNonEmpty(invoices)) return yield* new NotFound();
  const { read } = yield* Database;
  const { customerId, dueOn } = invoices[0];
  const { money: currency } = yield* asked(
    read.query.customers.findFirst({ where: { id: customerId }, with: { money: true } }),
  );
  const { href: link } = yield* Payables.pageOf({ id });
  return {
    invoices,
    facts: (wording: Wording) => ({
      invoice: namedInvoices(wording, ...invoices),
      balance: wording.format.money(money(Payables.balanceOf(invoices), currency)),
      dueOn: wording.format.day(dueOn),
      link,
    }),
  };
});

const aboutLink = Effect.fnUntraced(function* (jointPaymentId: JointPaymentId) {
  const { read } = yield* Database;
  const { jointPayment, ...link } = yield* asked(
    read.query.paymentLinks.findFirst({
      where: { jointPaymentId },
      with: { jointPayment: { with: { customer: { with: { money: true } } } } },
    }),
  );
  return { ...link, customer: jointPayment.customer };
});

/** With what some money moved, by the name that the customer knows it by. */
const wayOf = Effect.fnUntraced(function* (moved: PaidBy) {
  const modules = yield* Modules.namedOpenly;
  return ({ translate }: Wording) => ({ payMethod: paymentName(moved, { modules, translate }) });
});

const aboutReturn = Effect.fnUntraced(function* ({ amount, invoiceId: id }: Returned) {
  const { read } = yield* Database;
  const { customer, ...invoice } = yield* asked(
    read.query.invoices.findFirst({
      where: { id },
      with: { customer: { columns: { credit: true }, with: { money: true } } },
    }),
  );

  const { href: link } = yield* Site.invoicePage(id);
  return {
    facts: (wording: Wording) => ({
      invoice: namedInvoices(wording, invoice),
      amount: wording.format.money(amount),
      credit: wording.format.money(money(customer.credit, customer.money)),
      link,
    }),
  };
});

const aboutCorrection = Effect.fnUntraced(function* ({ correctionId: id }: { readonly correctionId: CorrectionId }) {
  const { read } = yield* Database;
  const { invoice, number, reason, total } = yield* asked(
    read.query.corrections.findFirst({ where: { id }, with: { invoice: { with: withMoney } } }),
  );
  const currency = invoice.customer.money;
  const { href: link } = yield* Site.invoicePage(invoice.id);
  const transfer = yield* transferOf(invoice.id, invoice.customerId);
  return {
    facts: (wording: Wording) => {
      const { format } = wording;
      return {
        note: number,
        invoice: namedInvoices(wording, invoice),
        reason,
        total: format.money(money(total, currency)),
        balance: format.money(money(balanceOf(invoice), currency)),
        dueOn: format.day(invoice.dueOn),
        ...transfer(wording),
        link,
      };
    },
  };
});

const findOrder = Effect.fnUntraced(function* (id: OrderId) {
  const { read } = yield* Database;
  const items = { ...withItems.items, with: ofPurchase.with };
  const order = yield* asked(
    read.query.orders.findFirst({
      where: { id },
      with: {
        invoice: { with: { items } },
        services: {
          columns: { id: true, ordered: true, setup: true, status: true },
          with: { product: { columns: { setup: true } } },
        },
        domains: {
          columns: { authCode: true, kind: true, name: true, status: true },
          with: { tld: { columns: { authCodeRequired: true } } },
        },
        ...withMoney,
      },
    }),
  );
  const { customer, invoice } = order;
  /**
   * What it costs, thing by thing, each by its name in the language of whoever reads. The lines of the invoice are in that
   * of the customer, whom the staff may not understand.
   */
  const thingsOf = (wording: Wording) => {
    if (Predicate.isNull(invoice)) return {};
    const policy = policyOf(invoice);
    const lines = Array.map(invoice.items, (item) => ({ about: purchaseOf(customer.id)(item), amount: item.amount }));
    const things = Array.map(Record.values(Array.groupBy(lines, ({ about }) => keyOf(about))), (alike) => ({
      description: purchaseName(wording, alike[0].about),
      amount: Amount.sumAll(Array.map(alike, Struct.get("amount"))),
    }));
    const taxes = Tax.charges(invoice, wording.translate);
    return costOf(things, taxes, policy.inclusive, customer.money, wording);
  };
  const factsOf = (wording: Wording) => ({
    order: order.number,
    customer: customer.name,
    ...(Predicate.isNull(invoice) ? { items: "", lines: [] } : costOfInvoice(invoice, customer.money, wording)),
    total: wording.format.money(money(order.total, customer.money)),
  });
  const { settings } = yield* Office;
  const { waitsUntil: startsOn } = Orders.courseOf(order, settings);
  // Something is registered or set up only once it is paid, and then not before nobody can withdraw from it any more.
  const isAwaited =
    order.withdrawal?.begins !== "later" &&
    (Array.some(order.domains, ({ status }) => status === "pending") ||
      Array.some(
        order.services,
        ({ product, setup, status }) => status === "pending" && (setup ?? product?.setup) === "payment",
      ));
  return {
    ...Struct.pick(order, ["customer", "domains", "invoice"]),
    isAwaited,
    right: order.withdrawal,
    keepsSetup: WithdrawalRights.keepsSetup(
      Array.flatMap(order.services, ({ id: serviceId, ordered }) =>
        ordered === null
          ? []
          : [
              {
                withdrawable: ordered.withdrawable,
                lines: Array.filter(invoice?.items ?? [], (item) => item.serviceId === serviceId),
              },
            ],
      ),
    ),
    startsOn,
    factsOf,
    thingsOf,
  };
});

/** What a text says of some domains, if there are any. */
const ofNames = (names: ReadonlyArray<HostName>, { format }: Wording, text: (names: string) => string): string =>
  Array.isReadonlyArrayEmpty(names) ? "" : text(format.list(Array.map(names, format.host)));

/** A withdrawal from a contract: what was said and when, and what goes back by which day. */
const aboutWithdrawal = Effect.fnUntraced(function* (id: ContractWithdrawalId) {
  const { read } = yield* Database;
  const { createdAt, customer, informedOn, madeBy, orderId, refund, said } = yield* asked(
    read.query.contractWithdrawals.findFirst({ where: { id }, with: withMoney }),
  );
  return {
    orderId,
    factsOf: (wording: Wording) => ({
      order: said.order,
      holdings: listed(said.parts, wording.format.list),
      customer: said.name,
      // Of a letter only the day is known.
      at: madeBy === "admin" ? wording.format.day(informedOn) : wording.format.instantWithZone(createdAt),
      amount: refund === 0 ? "" : wording.format.money(money(refund, customer.money)),
      until: refund === 0 ? "" : wording.format.day(addDays(informedOn, refundDays)),
    }),
  };
});

/** What a service is called, and how many it is of that. */
const calledIn = (
  wording: Wording,
  { quantity, ...item }: Parameters<typeof itemName>[0] & { readonly quantity: number },
): string => counted(wording, wording.translate(itemName(item)), quantity);

const aboutService = (...statuses: ReadonlyArray<ServiceStatus>) =>
  Effect.fnUntraced(function* (id: ServiceId) {
    const { read } = yield* Database;
    const service = yield* asked(
      read.query.services.findFirst({
        where: { id, status: { in: [...statuses] } },
        with: {
          customer: ofPayer,
          product: { with: { farewell: { with: { files: true } }, welcome: { with: { files: true } } } },
          server: true,
        },
      }),
    );
    const link = yield* Site.servicePage(id);
    const factsOf = (wording: Wording) => ({
      product: calledIn(wording, service),
      domain: service.domain === null ? "" : wording.format.host(service.domain),
      link: link.href,
    });
    return { service, factsOf };
  });

const mostNames = 3;

/** A certificate that a service is for. Of many names, those stand there that fit into a line. */
const aboutCertificate = Effect.fnUntraced(function* (
  { names, serviceId }: { readonly names: ReadonlyArray<CertificateName>; readonly serviceId: ServiceId },
  website: HostName | null = null,
) {
  const { factsOf } = yield* aboutService(...LiveServiceStatus.literals)(serviceId);
  const { href: link } = yield* Site.certificatePage(serviceId);
  return {
    facts: (wording: Wording) => ({
      ...factsOf(wording),
      link,
      names: wording.format.list([
        ...Array.map(Array.take(names, mostNames), wording.format.host),
        ...(names.length > mostNames ? ["…"] : []),
      ]),
      website: website === null ? "" : wording.format.host(website),
    }),
  };
});

/** A suspended service with the invoices that it is to run again for, and those of the add-ons that it does not run without. */
const aboutDebt = Effect.fnUntraced(function* (id: ServiceId) {
  const { read } = yield* Database;
  const { factsOf, service } = yield* aboutService("suspended")(id);
  const needed = yield* read.query.services.findMany({
    where: { parentId: id, status: { in: [...LiveServiceStatus.literals] }, product: { suspendsParent: true } },
    columns: { id: true },
  });
  const lines = yield* Effect.forEach([service, ...needed], (one) => Services.unpaidLines(one.id));
  const invoices = yield* read.query.invoices.findMany({
    where: { id: { in: Array.map(Array.flatten(lines), Struct.get("invoiceId")) } },
    orderBy: { dueOn: "asc", id: "asc" },
    with: withMoney,
  });
  const [first] = invoices;
  // They may have been paid before the mail is written.
  if (first === undefined) return yield* new NotFound();
  const { href: link } = yield* Payables.pageOf({ id: first.id });
  return {
    service,
    first,
    invoices,
    facts: (wording: Wording) => ({
      ...factsOf(wording),
      invoice: namedInvoices(wording, ...invoices),
      balance: wording.format.money(money(Payables.balanceOf(invoices), first.customer.money)),
      link,
    }),
  };
});

/** The day on which all that is in a service is deleted that ends on a day. None if another one has the same account. */
const deletedOn = Effect.fnUntraced(function* (
  service: Parameters<typeof deletionOn>[0] & Parameters<typeof otherHolder>[0],
  endsOn: CalendarDate,
  keptFor: number | null = null,
) {
  const { settings } = yield* Office;
  const isAlone = (yield* otherHolder(service)) === undefined;
  const day = isAlone ? deletionOn(service, endsOn, keptFor ?? settings.keepEndedFor) : null;
  return ({ format }: Wording) => (day === null ? "" : format.day(day));
});

/**
 * Says of every price that a mail names whether the taxes are in it, as the lists of the pages do. Where the operator
 * charges none, there is nothing to say of them.
 */
const saysTaxes = Effect.map(Office, ({ settings: { taxes, taxInclusive } }) => {
  const saidWith =
    (are: "in" | "out") =>
    (wording: Wording, price: Money, term: Cycle | null = null): string => {
      const said = term === null ? wording.format.money(price) : priceWithTerm(wording, price, term);
      return taxes ? wording.messages.mail.taxes[are](said) : said;
    };
  const whole = saidWith("in");
  return {
    /** What a customer pays in the end. */
    whole,
    /** A line about something that costs something else from some day on. */
    repriced: (
      wording: Wording,
      description: string,
      { cycle, next, now }: { readonly now: Money; readonly next: Money; readonly cycle: Cycle | null },
    ) => ({
      description,
      amount: wording.messages.mail.repriced({ now: wording.format.money(now), next: whole(wording, next, cycle) }),
    }),
    /** What is written as the operator writes prices, such as what has been used, and the limit that a customer sets for that. */
    written: saidWith(taxInclusive ? "in" : "out"),
  };
});

/** What a service costs from now on, and with the taxes that its customer pays. Nothing if it costs nothing. */
const priceOf = Effect.fnUntraced(function* ({
  customer,
  ...service
}: Effect.Success<ReturnType<ReturnType<typeof aboutService>>>["service"]) {
  const price = payerFrom(customer, yield* Taxes.now).whole.due(service.recurringAmount, itemTaxable(service));
  const says = yield* saysTaxes;
  return (wording: Wording) => (price.amount > 0 ? says.whole(wording, price) : "");
});

/** The end of a service that was asked for, also one that has come before the mail about it is written. */
const aboutEnding = Effect.fnUntraced(function* (id: CancelRequestId) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const { endsOn, keptFor, reason, serviceId } = yield* asked(
    read.query.cancelRequests.findFirst({ where: { id, withdrawnOn: { isNull: true } } }),
  );
  const { factsOf, service } = yield* aboutService(...ServiceStatus.literals)(serviceId);
  const isAhead = endsOn > today;
  const until = yield* deletedOn(service, endsOn, keptFor);
  return {
    isAhead,
    facts: (wording: Wording) => ({
      ...factsOf(wording),
      endsOn: isAhead ? wording.format.day(endsOn) : "",
      until: until(wording),
      reason,
    }),
  };
});

/** Where a service is, as programs and other providers have to be told. */
const placeIn = (
  service: {
    readonly ip: string;
    readonly product: Pick<typeof tables.products.$inferSelect, "nameservers"> | null;
  },
  server: Pick<typeof tables.servers.$inferSelect, "hostname" | "ip" | "nameservers"> | null | undefined,
) => ({
  server: server?.hostname ?? "",
  ip: service.ip === "" ? (server?.ip ?? "") : service.ip,
  nameservers: listed(OwnNameservers.ofAccount(service.product, server), Array.join("\n")),
});

/** When something is next to be paid for a service, and how much. */
const renewalOf = Effect.fnUntraced(function* (
  service: Parameters<typeof priceOf>[0] & Parameters<typeof Services.nextPayment>[0],
) {
  const price = yield* priceOf(service);
  const renewsOn = Services.nextPayment(service);
  return (wording: Wording) => ({
    renewsOn: renewsOn === null ? "" : wording.format.day(renewsOn),
    price: renewsOn === null ? "" : price(wording),
  });
});

/** Everything with which someone gets to a service. */
const aboutAccess = (...statuses: ReadonlyArray<ServiceStatus>) =>
  Effect.fnUntraced(function* (id: ServiceId) {
    const vault = yield* Vault;
    const { service, factsOf } = yield* aboutService(...statuses)(id);
    const password = service.password === null ? "" : yield* vault.open("service", service.password);
    const serviceFields = yield* CustomFields.textsOf(
      { _tag: "Service", serviceId: id, productId: service.productId },
      "customer",
    );
    const server = yield* wayIn(service);
    const renewal = yield* renewalOf(service);
    const license = (yield* Licenses.keyOf(id)) ?? "";
    const facts = (wording: Wording, { getsIn }: Reader) => ({
      ...factsOf(wording),
      ...renewal(wording),
      ...placeIn(service, server),
      username: service.username,
      password: getsIn ? password : hidden(password),
      license: getsIn ? license : hidden(license),
      serviceFields,
    });
    return { service, facts };
  });

const aboutDomain = Effect.fnUntraced(function* ({ domainId: id }: { readonly domainId: DomainId }) {
  const { read } = yield* Database;
  const { name, expiresOn } = yield* asked(read.query.domains.findFirst({ where: { id } }));
  const link = yield* Site.domainPage(name);
  return {
    facts: ({ format }: Wording) => ({
      domain: format.host(name),
      expiresOn: expiresOn === null ? "" : format.day(expiresOn),
      link: link.href,
    }),
  };
});

/** A transfer that came to nothing. */
const aboutTransfer = ({ domainId, reason }: { readonly domainId: DomainId; readonly reason: string }) =>
  Effect.map(aboutDomain({ domainId }), ({ facts }) => ({
    facts: (wording: Wording) => ({ ...facts(wording), reason }),
  }));

/** What becomes of a domain that expires, unless someone does something. */
const prospectOf = (
  domain: Pick<typeof tables.domains.$inferSelect, "autoRenew" | "expiresOn" | "nextDue" | "status">,
  price: string,
  { renewal }: Wording["messages"]["mail"],
): string => (Domains.awaitsRenewal(domain) ? renewal.paid : domain.autoRenew ? renewal.automatic(price) : renewal.off);

/** The expiry of a domain. Whoever it is registered for may not have the account that its page belongs to. */
const aboutExpiry = (...statuses: ReadonlyArray<DomainStatus>) =>
  Effect.fnUntraced(function* ({ domainId: id }: { readonly domainId: DomainId }) {
    const { read } = yield* Database;
    const { customer: payer, ...domain } = yield* asked(
      read.query.domains.findFirst({
        where: { id, status: { in: [...statuses] }, expiresOn: { isNotNull: true } },
        extras: withIncluded,
        with: { customer: { ...ofPayer, columns: { ...ofPayer.columns, groupId: true } }, ...withPlanned },
      }),
    );
    const prices = { currency: payer.money.code, groupId: payer.groupId };
    const late = yield* Domains.lateTerms(domain, yield* Pricing.findExtension(prices, domain.extension));
    const { href } = yield* Site.domainPage(domain.name);
    const { whole } = payerFrom(payer, yield* Taxes.now);
    const agreed = termPrice(domain, domain.planned, domain.nextDue);
    const renewal = whole.due(agreed, (yield* Taxes.ofDomains)(domain.name));
    const says = yield* saysTaxes;
    // One that is to be paid says itself what it costs.
    const invoice = yield* read.query.invoices.findFirst({
      where: { customerId: domain.customerId, status: "unpaid", items: { domainId: id } },
      orderBy: { dueOn: "asc", id: "asc" },
      with: withMoney,
    });
    // Whoever has the invoice already renews by paying it.
    const payment = invoice === undefined ? null : yield* Payables.pageOf({ id: invoice.id });
    return {
      ...(payment === null ? {} : { action: "pay" as const }),
      facts: (wording: Wording, { customerId }: Reader) => {
        const { format, messages } = wording;
        const day = (one: CalendarDate | null) => (Predicate.isNull(one) ? "" : format.day(one));
        const isTheirs = customerId === domain.customerId;
        const unpaid =
          invoice === undefined || !isTheirs
            ? { invoice: namedInvoices(wording), balance: "", dueOn: "" }
            : {
                invoice: namedInvoices(wording, invoice),
                balance: format.money(money(balanceOf(invoice), invoice.customer.money)),
                dueOn: format.day(invoice.dueOn),
              };
        return {
          ...unpaid,
          domain: format.host(domain.name),
          expiresOn: day(domain.expiresOn),
          renewableUntil: day(domain.expiresOn && addDays(domain.expiresOn, daysOf(late))),
          renewal: prospectOf(domain, says.whole(wording, renewal), messages.mail),
          link: isTheirs ? (payment?.href ?? href) : "",
        };
      },
    };
  });

type Conversation = typeof tables.tickets.$inferSelect & Pick<Ticket, "department">;

/** What a mail has to know of the ticket that it is about, and of the message that it repeats, if it does. */
const subjectFrom = (ticket: Conversation, replyId: TicketReplyId | null): Ticket => {
  const { guestEmail, guestName } = ticket;
  const guest = guestEmail === null || guestName === null ? null : { name: guestName, email: guestEmail };
  return { ...ticket, guest, replyId };
};

/** A message in a ticket. Some are only for staff. */
const findReply = Effect.fnUntraced(function* (id: TicketReplyId, side: "for staff" | "for the requester") {
  const { read } = yield* Database;
  const { ticket, ...reply } = yield* asked(
    read.query.ticketReplies.findFirst({
      where: { id, ...(side === "for staff" ? {} : shared) },
      with: { admin: true, contact: true, ticket: { with: { customer: true, department: true } } },
    }),
  );
  return { reply, ticket, subject: subjectFrom(ticket, id) };
});

/** Who has written a message in a ticket. */
const authorOf = Effect.fnUntraced(function* ({
  reply,
  ticket,
}: Pick<Effect.Success<ReturnType<typeof findReply>>, "reply" | "ticket">) {
  const { settings } = yield* Office;
  if (reply.author === "staff") return reply.admin?.name ?? settings.companyName;
  return reply.sender ?? reply.contact?.name ?? reply.contact?.email ?? ticket.customer?.name ?? ticket.guestName ?? "";
});

/** Where each of those who get a mail about a ticket finds it. Only those who can open its page are sent there. */
const linksTo = Effect.fnUntraced(function* ({ accessKey, customerId, guestEmail, number }: Conversation) {
  const page = yield* Effect.provideService(Site.ticketPage(number, null), Site.Within, customerId);
  const key = accessKey === null ? null : Redacted.value(yield* GuestKeys.open(accessKey));
  const guestPage = yield* Site.ticketPage(number, key);
  return (reader: Reader): Fact => {
    if (reader.customerId !== null && reader.customerId === customerId) return page.href;
    return reader.address === guestEmail ? Redacted.make(guestPage.href) : "";
  };
});

/** A ticket of a guest to whom it leads, for as long as it does. */
const aboutTicketLink = Effect.fnUntraced(function* ({ ticketId: id }: { readonly ticketId: TicketId }) {
  const { read } = yield* Database;
  const ticket = yield* asked(
    read.query.tickets.findFirst({
      where: { id, accessEndsAt: { isNotNull: true } },
      with: { department: true, state: true },
    }),
  );
  const linkFor = yield* linksTo(ticket);
  return {
    ticket: subjectFrom(ticket, null),
    language: ticket.language,
    facts: ({ format }: Wording, reader: Reader) => ({
      ticket: ticket.number,
      subject: ticket.subject,
      link: linkFor(reader),
      validUntil: ticket.accessEndsAt === null ? "" : format.instantWithZone(ticket.accessEndsAt),
    }),
  };
});

/** Paid work in a ticket, for as long as the customer can accept it. */
const aboutFee = Effect.fnUntraced(function* ({ feeId: id }: { readonly feeId: TicketFeeId }) {
  const { read } = yield* Database;
  const { ticket, ...fee } = yield* asked(
    read.query.ticketFees.findFirst({
      where: { id, state: "offered" },
      with: { ticket: { with: { department: true, state: true } } },
    }),
  );
  const { total } = yield* asked(
    Effect.map(Fees.entries(ticket.id), (entries) =>
      Option.getOrUndefined(Array.findFirst(entries, (entry) => entry.id === id)),
    ),
  );
  const linkFor = yield* linksTo(ticket);
  return {
    ticket: subjectFrom(ticket, null),
    language: ticket.language,
    facts: ({ format }: Wording, reader: Reader) => ({
      ticket: ticket.number,
      subject: ticket.subject,
      description: fee.description,
      total: format.money(total),
      validUntil: format.day(fee.validUntil),
      link: linkFor(reader),
    }),
  };
});

/** A ticket that is done. Whoever has written in the meantime is not told that it is. */
const aboutClosed = Effect.fnUntraced(function* (id: TicketId) {
  const { read } = yield* Database;
  const { state, ...ticket } = yield* asked(
    read.query.tickets.findFirst({ where: { id }, with: { department: true, state: true } }),
  );
  if (state.meaning !== "done") return yield* new NotFound();
  const linkFor = yield* linksTo(ticket);
  return {
    ticket: subjectFrom(ticket, null),
    factsOf: (reader: Reader) => ({ ticket: ticket.number, subject: ticket.subject, link: linkFor(reader) }),
  };
});

/** A ticket for whoever opened it, and for those who get copies. */
/** So many messages stand below an answer, and so much of each. */
const mostEarlier = 5;
const longestEarlier = 2000;

/** What both sides have written before an answer, the latest first. Of what is long, the page has the rest. */
const earlierThan = Effect.fnUntraced(function* ({
  reply,
  ticket,
}: Pick<Effect.Success<ReturnType<typeof findReply>>, "reply" | "ticket">) {
  const { read } = yield* Database;
  const found = yield* read.query.ticketReplies.findMany({
    where: { ticketId: ticket.id, id: { lt: reply.id }, ...shared },
    orderBy: { id: "desc" },
    limit: mostEarlier,
    with: { admin: true, contact: true },
  });
  return yield* Effect.forEach(found, (each) =>
    Effect.gen(function* () {
      const passage = yield* passageOf(each);
      const text = textOf(passage);
      return {
        actor: yield* authorOf({ reply: each, ticket }),
        writtenAt: each.createdAt,
        message:
          text.length > longestEarlier
            ? `${String.trimEnd(String.replace(/\p{Cs}$/u, "")(String.takeLeft(text, longestEarlier)))}…`
            : passage,
      };
    }),
  );
});

const aboutTicket = Effect.fnUntraced(function* ({ replyId }: { readonly replyId: TicketReplyId }) {
  const found = yield* findReply(replyId, "for the requester");
  const { reply, ticket, subject } = found;
  const message = yield* passageOf(reply);
  const actor = yield* authorOf(found);
  const earlier = yield* earlierThan(found);
  const linkFor = yield* linksTo(ticket);
  return {
    ticket: subject,
    language: ticket.language,
    speaker: reply.author === "staff" ? reply.admin?.name : undefined,
    facts: ({ format }: Wording, reader: Reader) => {
      const link = linkFor(reader);
      return {
        ticket: ticket.number,
        subject: ticket.subject,
        actor,
        at: format.instantWithZone(reply.createdAt),
        message,
        link,
        // Whoever only gets copies has no page with what was said before, and does not learn it here.
        earlier:
          link === ""
            ? []
            : Array.map(earlier, ({ writtenAt, ...each }) => ({ ...each, at: format.instantWithZone(writtenAt) })),
      };
    },
  };
});

/** The last message of the side that asked, or what staff have asked it if it has not written yet. */
const lastReplyOf = Effect.fnUntraced(function* (ticketId: TicketId) {
  const { read } = yield* Database;
  const last = (author: ReplyAuthor | { readonly ne: ReplyAuthor }) =>
    read.query.ticketReplies.findFirst({
      where: { ticketId, author, ...shared },
      orderBy: { id: "desc" },
      columns: { id: true },
    });
  // Where nobody has said anything yet, there is what staff noted as they opened the ticket.
  const noted = read.query.ticketReplies.findFirst({
    where: { ticketId },
    orderBy: { id: "asc" },
    columns: { id: true },
  });
  const { id } = (yield* last({ ne: "staff" })) ?? (yield* last("staff")) ?? (yield* asked(noted));
  return id;
});

/** What staff are told about a message in a ticket. */
const aboutTicketForStaff = Effect.fnUntraced(function* (id: TicketReplyId) {
  const found = yield* findReply(id, "for staff");
  const { reply, ticket, subject } = found;
  const message = yield* passageOf(reply);
  const author = yield* authorOf(found);
  const { href: link } = yield* Site.staffTicketPage(ticket.id);
  return {
    ticket: subject,
    facts: () => ({
      ticket: ticket.number,
      customer: author,
      subject: ticket.subject,
      message,
      link,
    }),
  };
});

/** By what somebody got something to look after, and the note with what they have to know of it. */
const findGiving = Effect.fnUntraced(function* (activityId: ActivityId) {
  const { read } = yield* Database;
  const { activity: event, note } = yield* asked(
    read.query.givings.findFirst({
      where: { activityId },
      with: { activity: { with: Logs.whoActed }, note: true },
    }),
  );
  return { event, note };
});

/** Who did what an entry of the log tells of. If nobody did, it was a rule or wsctl. */
const giverIn = (
  { messages: { vocabulary } }: Wording,
  event: Effect.Success<ReturnType<typeof findGiving>>["event"],
) => Logs.nameOf(event) ?? vocabulary.actorKind[event.actor];

/** What a customer has, and what they have to pay. */
const aboutCustomer = Effect.fnUntraced(function* (
  id: CustomerId,
  /** What asks which of their services it is about. */
  conditions: ReadonlyArray<ServiceConditions> = [],
) {
  const { read } = yield* Database;
  const { money: currency } = yield* asked(read.query.customers.findFirst({ where: { id }, with: { money: true } }));
  const having = { customerId: id } as const;
  const invoices = yield* Effect.forEach(
    yield* read.query.invoices.findMany({
      where: { ...having, status: "unpaid" },
      orderBy: { dueOn: "asc", id: "asc" },
    }),
    (invoice) => Effect.map(Site.invoicePage(invoice.id), ({ href }) => ({ ...invoice, link: href })),
  );
  const running = yield* read.query.services.findMany({
    // Add-ons belong to the service that they are for.
    where: { ...having, parentId: { isNull: true }, status: { in: [...LiveServiceStatus.literals] } },
    orderBy: { id: "asc" },
    with: { product: { columns: { name: true } }, server: { columns: { name: true } } },
  });
  const meant = Array.isReadonlyArrayEmpty(conditions) ? [] : yield* servicesMeant(id, conditions);
  const fitting = Array.filter(running, (service) => Array.contains(meant, service.id));
  const services = yield* Effect.forEach(
    // What the mail is about may have moved on before it is written.
    Array.isReadonlyArrayNonEmpty(fitting) ? fitting : running,
    (service) => Effect.map(Site.servicePage(service.id), ({ href }) => ({ ...service, link: href })),
  );
  const domains = yield* Effect.forEach(
    yield* read.query.domains.findMany({
      where: { ...having, status: { in: [...LiveDomainStatus.literals] } },
      orderBy: { name: "asc" },
    }),
    (domain) => Effect.map(Site.domainPage(domain.name), ({ href }) => ({ ...domain, link: href })),
  );
  const { href: link } = yield* Site.signInPage;
  return {
    facts: (wording: Wording, { address }: Reader) => {
      const { format } = wording;
      return {
        email: address,
        unpaid: format.money(money(Amount.sumAll(Array.map(invoices, balanceOf)), currency)),
        invoices: Array.map(invoices, (invoice) => ({
          invoice: invoice.number ?? "",
          balance: format.money(money(balanceOf(invoice), currency)),
          dueOn: format.day(invoice.dueOn),
          link: invoice.link,
        })),
        services: Array.map(services, ({ domain, link: page, server, ...service }) => ({
          product: calledIn(wording, service),
          domain: domain === null ? "" : format.host(domain),
          server: server?.name ?? "",
          link: page,
        })),
        domains: Array.map(domains, ({ expiresOn, link: page, name }) => ({
          domain: format.host(name),
          expiresOn: expiresOn === null ? "" : format.day(expiresOn),
          link: page,
        })),
        link,
      };
    },
  };
});

const momentIn = ({ format }: Wording, at: DateTime.Utc | null) =>
  Predicate.isNull(at) ? "" : format.instantWithZone(at);

/** A text with the marks of Markdown in every language that has it. */
const drawnIn = Effect.fnUntraced(function* (body: Translated) {
  const written = Array.flatMap(languagesOf(body), (language) =>
    Array.map(Array.fromNullishOr(body[language]), (text) => ({ language, text })),
  );
  const passages = yield* Effect.forEach(written, ({ language, text }) =>
    Effect.map(drawn(text, { isOwn: true }), (passage) => [language, passage] as const),
  );
  const found: InEach<Passage> = Record.fromEntries(passages);
  return found;
});

/** An issue of the network, with a text about it in every language in which staff have written it. */
const aboutIssue = Effect.fnUntraced(function* (
  { id, title }: Pick<typeof tables.networkIssues.$inferSelect, "id" | "title">,
  body: Translated,
) {
  const { href: link } = yield* Site.networkIssuePage(id);
  const message = yield* drawnIn(body);
  return {
    facts: ({ find, translate }: Wording) => ({
      subject: translate(title),
      message: find(message)?.text ?? "",
      link,
    }),
  };
});

/** What a quote says that its reader accepts or has accepted. */
const termsOf = (quote: Omit<QuoteView, "dueOn" | "order" | "withdrawal">, wording: Wording) => {
  const lines = Array.map(quote.lines, ({ amount, description, quantity }) => ({
    description: counted(wording, description, quantity),
    amount,
  }));
  return {
    quote: quote.number,
    subject: quote.subject,
    ...costOf(lines, quote.taxes, quote.taxInclusive, quote.currency, wording),
    total: wording.format.money(money(quote.total, quote.currency)),
  };
};

type Uses<Name extends Purpose> = Effect.Effect<About<FactsFor<VariableOf<Name>>>, unknown, unknown>;

/** What is to say of a key that ends soon. Whoever has replaced it meanwhile knows. */
const endOfKey = Effect.fnUntraced(function* (id: ApiKeyId) {
  const { read } = yield* Database;
  const { days, description, ending, expiresAt, successorId } = yield* asked(
    read.query.apiKeys.findFirst({
      where: { id },
      columns: { description: true, ending: true, expiresAt: true, successorId: true },
      with: { days: { columns: { lastAt: true }, orderBy: { day: "desc" }, limit: 1 } },
    }),
  );
  if (expiresAt === null || successorId !== null) return yield* new NotFound();
  return ({ format }: Wording) => ({
    description,
    ending,
    until: format.instantWithZone(expiresAt),
    at: Option.match(Array.head(days), {
      onNone: () => "",
      onSome: ({ lastAt }) => format.instantWithZone(lastAt),
    }),
  });
});

const nameOfAccount = Effect.fnUntraced(function* (id: CustomerId) {
  const { read } = yield* Database;
  return accountName(
    yield* asked(read.query.customers.findFirst({ where: { id }, columns: { company: true, name: true } })),
  );
});

/** When an account closes or has closed, with its name. */
const closingOf = Effect.fnUntraced(function* (id: CustomerId) {
  const { read } = yield* Database;
  const { closing, ...account } = yield* asked(
    read.query.customers.findFirst({ where: { id }, columns: { company: true, name: true, closing: true } }),
  );
  return { customer: accountName(account), ...(yield* asked(Effect.succeed(closing ?? undefined))) };
});

/** What a customer asked to be done with their data, and by when they hear of it. */
const aboutDataRequest = Effect.fnUntraced(function* ({
  dataRequestId: id,
}: {
  readonly dataRequestId: DataRequestId;
}) {
  const { read } = yield* Database;
  const { customer, ...request } = yield* asked(
    read.query.dataRequests.findFirst({ where: { id }, with: { customer: { columns: { id: true, name: true } } } }),
  );
  const { href: link } = yield* Effect.provideService(Site.dataPage, Site.Within, customer.id);
  return {
    request,
    facts: ({ format, messages }: Wording) => ({
      customer: customer.name,
      event: messages.vocabulary.dataRequestKind[request.kind],
      dueOn: format.day(request.dueOn),
      reason: request.postponedFor ?? "",
      link,
    }),
  };
});

/** A code with which somebody goes on in the browser that has asked for it. */
const aboutCode = ({
  code,
  device,
  ip,
  until,
}: Pick<typeof Message.cases.SignInCode.Type, "code" | "device" | "ip" | "until">) =>
  Effect.succeed({
    facts: ({ format, messages }: Wording, { address }: Reader) => ({
      code,
      email: address,
      until: format.instantWithZone(until),
      device: messages.device(device),
      origin: ip,
    }),
  });

const abouts = {
  Welcome: () =>
    Effect.map(Site.signInPage, ({ href: link }) => ({
      facts: (_: Wording, { address }: Reader) => ({ email: address, link }),
    })),
  VerifyEmail: ({ link, opened, until }) =>
    Effect.succeed({
      facts: ({ format, messages }, { address }) => ({
        customer: opened?.account ?? "",
        email: address,
        until: format.instantWithZone(until),
        event: opened?.hasPassword === false ? messages.mail.withoutPassword : "",
        link,
      }),
    }),
  ResetPassword: ({ from, link, until }) =>
    Effect.succeed({
      facts: ({ format, messages }, { address }) => ({
        email: address,
        until: format.instantWithZone(until),
        device: from === null ? "" : messages.device(from.device),
        origin: from === null ? "" : from.ip,
        link,
      }),
    }),
  SignInCode: aboutCode,
  PasswordCode: aboutCode,
  ConfirmationCode: aboutCode,
  AccountCode: aboutCode,
  PhoneCode: ({ code, until }) =>
    Effect.succeed({ facts: ({ format }) => ({ code, until: format.instantWithZone(until) }) }),
  MailCodesOff: ({ device, ip }) =>
    Effect.succeed({ facts: ({ messages }) => ({ device: messages.device(device), origin: ip }) }),
  SignInServiceOff: ({ service }) =>
    Effect.map(Site.signInPage, ({ href: link }) => ({
      facts: (_: Wording, { address }: Reader) => ({ signInService: service, email: address, link }),
    })),
  PasswordLocked: ({ device, ip, until }) =>
    Effect.succeed({
      facts: ({ format, messages }) => ({
        until: format.instantWithZone(until),
        device: messages.device(device),
        origin: ip,
      }),
    }),
  SecondStepLocked: Effect.fnUntraced(function* ({ device, ip, realm, until }) {
    const { href: link } = yield* Site.securityPage(realm);
    return {
      facts: ({ format, messages }) => ({
        until: format.instantWithZone(until),
        device: messages.device(device),
        origin: ip,
        link,
      }),
    };
  }),
  SecondStepsEnding: ({ link, until }) =>
    Effect.succeed({ facts: ({ format }) => ({ until: format.instantWithZone(until), link }) }),
  Invitation: ({ link, until }) =>
    Effect.succeed({
      facts: ({ format }, { address }) => ({ email: address, until: format.instantWithZone(until), link }),
    }),
  AccountInvitation: Effect.fnUntraced(function* ({ contactId: id, link, until }) {
    const { read } = yield* Database;
    const { customer } = yield* asked(read.query.contacts.findFirst({ where: { id }, with: { customer: true } }));
    return {
      facts: ({ format }) => ({ customer: accountName(customer), until: format.instantWithZone(until), link }),
    };
  }),
  MemberInvited: Effect.fnUntraced(function* ({ customerId, name: invited, permissions }) {
    const customer = yield* nameOfAccount(customerId);
    const { href: link } = yield* Effect.provideService(Site.membersPage, Site.Within, customerId);
    return {
      facts: (words) => ({
        customer,
        invited,
        permissions: listed(permissions, (all) => permissionsIn(words, all)),
        link,
      }),
    };
  }),
  InvitationDeclined: Effect.fnUntraced(function* ({ customerId, name: invited }) {
    const customer = yield* nameOfAccount(customerId);
    return { facts: () => ({ customer, invited }) };
  }),
  InvitationWanted: Effect.fnUntraced(function* ({ customerId, name: invited }) {
    const customer = yield* nameOfAccount(customerId);
    const { href: link } = yield* Effect.provideService(Site.membersPage, Site.Within, customerId);
    return { facts: () => ({ customer, invited, link }) };
  }),
  PermissionsRequested: Effect.fnUntraced(function* ({ contactId, customerId, name: member, note, permissions, time }) {
    const customer = yield* nameOfAccount(customerId);
    const { href: link } = yield* Effect.provideService(Site.memberPage(contactId), Site.Within, customerId);
    return {
      facts: (words) => ({
        customer,
        member,
        permissions: listed(permissions, (all) => permissionsIn(words, all)),
        time: words.messages.vocabulary.permissionTime[time],
        reason: note,
        link,
      }),
    };
  }),
  PermissionsGranted: Effect.fnUntraced(function* ({ customerId, permissions, until }) {
    const customer = yield* nameOfAccount(customerId);
    const { href: link } = yield* Effect.provideService(Site.homePage, Site.Within, customerId);
    return {
      facts: (words) => ({
        customer,
        permissions: listed(permissions, (all) => permissionsIn(words, all)),
        until: until === null ? "" : words.format.instantWithZone(until),
        link,
      }),
    };
  }),
  PermissionsDeclined: Effect.fnUntraced(function* ({ customerId, permissions }) {
    const customer = yield* nameOfAccount(customerId);
    return { facts: (words) => ({ customer, permissions: listed(permissions, (all) => permissionsIn(words, all)) }) };
  }),
  EmailChanged: ({ email }) => Effect.succeed({ facts: () => ({ email }) }),
  EmailReplaced: ({ email, link, until }) =>
    Effect.succeed({ facts: ({ format }) => ({ email, until: format.instantWithZone(until), link }) }),
  SignInChanged: ({ change }) =>
    Effect.succeed({ facts: ({ messages }) => ({ change: messages.mail.signInChange[change] }) }),
  NewSignIn: Effect.fnUntraced(function* ({ at, device, ip, realm }) {
    const { href: link } = yield* Site.securityPage(realm);
    return {
      facts: ({ format, messages }) => ({
        at: format.instantWithZone(at),
        device: messages.device(device),
        origin: ip,
        link,
      }),
    };
  }),
  KeyEnding: Effect.fnUntraced(function* ({ customerId, keyId }) {
    const customer = yield* nameOfAccount(customerId);
    const told = yield* endOfKey(keyId);
    const { href: link } = yield* Site.accountKeyPage(keyId);
    return { facts: (wording) => ({ customer, ...told(wording), link }) };
  }),
  AddressChanged: ({ email }) => Effect.succeed({ facts: () => ({ email }) }),
  OwnerChanged: Effect.fnUntraced(function* ({ customerId: id }) {
    const { read } = yield* Database;
    const { name, owner } = yield* asked(read.query.customers.findFirst({ where: { id }, with: { owner: true } }));
    const { name: ownerName } = yield* asked(Effect.succeed(owner ?? undefined));
    return { facts: () => ({ customer: name, owner: ownerName }) };
  }),
  AccountsMerged: aboutOther,
  AccountsSplit: aboutOther,
  AccountOffered: Effect.fnUntraced(function* ({ customerId: id, until }) {
    const { read } = yield* Database;
    // It may have ended before the mail is written.
    yield* asked(read.query.handovers.findFirst({ where: { customerId: id, until } }));
    const { name, owner } = yield* asked(read.query.customers.findFirst({ where: { id }, with: { owner: true } }));
    const { name: ownerName } = yield* asked(Effect.succeed(owner ?? undefined));
    const { href: link } = yield* Site.accountsPage;
    return { facts: ({ format }) => ({ customer: name, owner: ownerName, until: format.day(until), link }) };
  }),
  OfferDeclined: Effect.fnUntraced(function* ({ customerId, name: invited }) {
    const customer = yield* nameOfAccount(customerId);
    return { facts: () => ({ customer, invited }) };
  }),
  AccountCloses: Effect.fnUntraced(function* ({ customerId }) {
    // Staff may have thought better of it before the mail is written.
    const { closesOn, customer, erasesOn } = yield* closingOf(customerId);
    const { href: link } = yield* Effect.provideService(Site.homePage, Site.Within, customerId);
    return {
      facts: ({ format }) => ({
        customer,
        day: format.day(closesOn),
        until: erasesOn === null ? "" : format.day(erasesOn),
        link,
      }),
    };
  }),
  AccountStays: Effect.fnUntraced(function* ({ customerId }) {
    const { read } = yield* Database;
    // It may be to close once more by now.
    const { name: customer } = yield* asked(
      read.query.customers.findFirst({ where: { id: customerId, closing: { isNull: true } }, columns: { name: true } }),
    );
    const { href: link } = yield* Effect.provideService(Site.homePage, Site.Within, customerId);
    return { facts: () => ({ customer, link }) };
  }),
  AccountClosed: Effect.fnUntraced(function* ({ customerId }) {
    const { customer, erasesOn } = yield* closingOf(customerId);
    return { facts: ({ format }) => ({ customer, until: erasesOn === null ? "" : format.day(erasesOn) }) };
  }),
  DataLoaded: Effect.fnUntraced(function* ({ at, customerId }) {
    const customer = yield* nameOfAccount(customerId);
    const { href: link } = yield* Site.securityPage("customer");
    return { facts: ({ format }) => ({ customer, at: format.instantWithZone(at), link }) };
  }),
  DataRequested: aboutDataRequest,
  DataRequestWithdrawn: aboutDataRequest,
  DataTold: Effect.fnUntraced(function* (message) {
    const { facts, request } = yield* aboutDataRequest(message);
    const { answer, answeredAt } = request;
    const told = yield* asked(Effect.succeed(answer?._tag === "Told" ? answer : undefined));
    const words = yield* drawn(told.words, { isOwn: true });
    const until =
      Array.isReadonlyArrayNonEmpty(told.parts) && answeredAt !== null ? loadableUntil(answeredAt, told) : null;
    return {
      facts: (wording) => ({
        ...facts(wording),
        message: words,
        until: until === null ? "" : wording.format.instantWithZone(until),
      }),
    };
  }),
  ErasureDeclined: Effect.fnUntraced(function* (message) {
    const { facts, request } = yield* aboutDataRequest(message);
    const { answer } = request;
    const { grounds, words } = yield* asked(Effect.succeed(answer?._tag === "Declined" ? answer : undefined));
    const said = yield* drawn(words, { isOwn: true });
    return {
      facts: (wording) => ({
        ...facts(wording),
        reason: wording.format.list(Array.map(grounds, (ground) => wording.messages.vocabulary.erasureGround[ground])),
        message: said,
      }),
    };
  }),
  DataRequestPostponed: aboutDataRequest,
  ErasurePlanned: Effect.fnUntraced(function* ({ customerId }) {
    // Staff may have thought better of it before the mail is written.
    const { customer, erasesOn } = yield* closingOf(customerId);
    const day = yield* asked(Effect.succeed(erasesOn ?? undefined));
    return { facts: ({ format }) => ({ customer, until: format.day(day) }) };
  }),
  SignatureWanted: Effect.fnUntraced(function* ({ fileId: id }) {
    const { read } = yield* Database;
    // It may be signed, or not wanted any more, before the mail is written.
    const { signBy, title } = yield* asked(
      read.query.customerFiles.findFirst({
        where: { id, standing: "to_sign" },
        columns: { signBy: true, title: true },
      }),
    );
    const { href: link } = yield* Site.filesPage;
    return { facts: ({ format }) => ({ file: title, dueOn: signBy === null ? "" : format.day(signBy), link }) };
  }),
  OrderConfirmation: Effect.fnUntraced(function* ({ orderId }) {
    const { customer, domains, factsOf, invoice, isAwaited, keepsSetup, right, startsOn } = yield* findOrder(orderId);
    const { settings } = yield* Office;
    const { href: link } = yield* Site.orderPage(orderId);
    const withdrawal =
      right === null
        ? {}
        : yield* drawnIn(yield* WithdrawalRights.confirmation(customer, right, { domains, keepsSetup }));
    const unpaid = invoice?.status === "unpaid" ? invoice : null;
    const transfer = unpaid === null ? null : yield* transferOf(unpaid.id, customer.id);
    const isComing = unpaid !== null && isAwaited;
    const waiting = Array.filter(domains, ({ status }) => status === "pending");
    const moving = Array.filter(waiting, ({ kind }) => kind === "transfer");
    return {
      facts: (wording) => ({
        ...factsOf(wording),
        unreserved: isComing
          ? ofNames(WithdrawalRights.unreservedIn(waiting), wording, wording.messages.document.withdrawal.unreserved)
          : "",
        // Nearly every domain is locked where it is, and not every registry tells.
        todo: Array.join(
          [
            ofNames(Array.map(moving, Struct.get("name")), wording, wording.messages.mail.beforeTransfer.lock),
            ofNames(
              Array.map(Array.filter(moving, Domains.lacksCode), Struct.get("name")),
              wording,
              wording.messages.mail.beforeTransfer.code,
            ),
          ],
          "\n",
        ),
        transfer: transfer === null ? "" : transfer(wording).transfer,
        balance: unpaid === null ? "" : wording.format.money(money(balanceOf(unpaid), customer.money)),
        dueOn: unpaid === null ? "" : wording.format.day(unpaid.dueOn),
        event: isComing ? wording.messages.mail.onceArrived : "",
        startsOn: startsOn === null ? "" : wording.format.day(startsOn),
        link,
        withdrawal: wording.find(withdrawal)?.text ?? "",
      }),
      ...(unpaid !== null && settings.mailFirstInvoice ? { invoiceId: unpaid.id } : {}),
    };
  }),
  OrderCancelled: Effect.fnUntraced(function* ({ back, message, orderId }) {
    const { read } = yield* Database;
    // It may be back before the mail is written.
    const order = yield* asked(
      read.query.orders.findFirst({
        where: { id: orderId, status: { in: [...WithdrawnStatus.literals] } },
        columns: { number: true },
      }),
    );
    const link = yield* Site.orderPage(orderId);
    return {
      facts: (wording) => ({
        order: order.number,
        message,
        amount: sumIn(wording, back?.refund),
        credited: sumIn(wording, back?.credited),
        link: link.href,
      }),
    };
  }),
  ContractWithdrawn: Effect.fnUntraced(function* ({ withdrawalId }) {
    const { factsOf, orderId } = yield* aboutWithdrawal(withdrawalId);
    const link = orderId === null ? yield* Site.withdrawalPage : yield* Site.orderPage(orderId);
    return { facts: (wording, { address }) => ({ ...factsOf(wording), email: address, link: link.href }) };
  }),
  InvoiceCreated: aboutUnpaid,
  InvoiceReminder: aboutUnpaid,
  InvoiceOverdue: Effect.fnUntraced(function* ({ invoiceId, notice }) {
    const { facts, invoice } = yield* aboutInvoice("unpaid")({ invoiceId });
    const { today } = yield* Office;
    // It may have another day meanwhile.
    if (invoice.dueOn >= today) return yield* new NotFound();
    const suspendOn = yield* Ahead.suspensionOf(invoice);
    const holdings = yield* holdingsOn(invoice.items);
    const transfer = yield* transferOf(invoiceId, invoice.customerId);
    return {
      facts: (wording) => ({
        ...facts(wording),
        ...transfer(wording),
        daysLate: wording.format.days(daysUntil(invoice.dueOn, today)),
        notice: wording.format.number(notice),
        holdings: holdings(wording),
        suspendOn: suspendOn === null ? "" : wording.format.day(suspendOn),
      }),
    };
  }),
  SuspensionMoved: Effect.fnUntraced(function* ({ invoiceId, was }) {
    const { facts, invoice } = yield* aboutInvoice("unpaid")({ invoiceId });
    const suspendOn = yield* Ahead.suspensionOf(invoice);
    // The rules may be as before again when the mail is written.
    if (suspendOn === null || suspendOn === was) return yield* new NotFound();
    const holdings = yield* holdingsOn(invoice.items);
    const transfer = yield* transferOf(invoiceId, invoice.customerId);
    return {
      facts: (wording) => ({
        ...facts(wording),
        ...transfer(wording),
        holdings: holdings(wording),
        day: was === null ? "" : wording.format.day(was),
        suspendOn: wording.format.day(suspendOn),
      }),
    };
  }),
  InvoiceHeld: Effect.fnUntraced(function* ({ invoiceId, respite }) {
    const { facts, invoice } = yield* aboutInvoice("unpaid")({ invoiceId });
    // Staff may have thought better of it before the mail is written.
    if (respite !== "Later" && invoice.hold?._tag !== respite) return yield* new NotFound();
    const until = respite === "Later" ? invoice.dueOn : waitsUntil(invoice.hold);
    const suspendOn = yield* Ahead.suspensionOf(invoice);
    const holdings = yield* holdingsOn(invoice.items);
    const transfer = yield* transferOf(invoiceId, invoice.customerId);
    return {
      facts: (wording) => {
        const day = until === null ? "" : wording.format.day(until);
        return {
          ...facts(wording),
          ...transfer(wording),
          event: wording.messages.mail.respite[respite](day),
          awaitedUntil: respite === "Payment" ? day : "",
          holdings: holdings(wording),
          suspendOn: suspendOn === null ? "" : wording.format.day(suspendOn),
        };
      },
    };
  }),
  InvoicePaid: Effect.fnUntraced(function* (message) {
    const { facts, invoice } = yield* aboutInvoice("paid")(message);
    const payment = yield* paymentOf(invoice);
    const start = yield* startOf(invoice.id);
    return { facts: (wording) => ({ ...facts(wording), ...payment(wording), ...start(wording) }) };
  }),
  PaymentPending: Effect.fnUntraced(function* (message) {
    const { facts, invoices } = yield* aboutPayable(message);
    // It may have come, or failed, before the mail is written.
    const [hold] = Array.flatMap(invoices, ({ hold: each }) => (each?._tag === "Payment" ? [each] : []));
    if (hold === undefined) return yield* new NotFound();
    // Of what is taken from their bank account customers are told before: how much, on which day, and with which mandate.
    const debit = yield* Debits.underWay(message.payableId);
    return {
      facts: (wording) => {
        const { day } = wording.format;
        return debit === null
          ? {
              ...facts(wording),
              awaitedUntil: day(hold.until),
              collectOn: "",
              payMethod: "",
              mandate: "",
              creditorId: "",
            }
          : {
              ...facts(wording),
              awaitedUntil: "",
              collectOn: day(debit.day),
              payMethod: debit.account,
              mandate: debit.mandate,
              creditorId: debit.creditorId,
            };
      },
    };
  }),
  PaymentFailed: Effect.fnUntraced(function* (message) {
    const { facts, invoices } = yield* aboutPayable(message);
    const [invoice] = invoices;
    const [failure] = yield* ofAccount(invoice.customerId)(OwnInvoices.failuresOf(invoice.id));
    const charge = yield* chargeOf(invoice);
    const suspendOn = yield* Ahead.suspensionOf(invoice);
    const holdings = yield* holdingsOn(Array.flatMap(invoices, Struct.get("items")));
    const modules = yield* Modules.namedOpenly;
    return {
      facts: (wording) => {
        const { format, messages, translate } = wording;
        const cause = failure?.cause ?? null;
        return {
          ...facts(wording),
          chargeOn: charge(wording).chargeOn,
          holdings: holdings(wording),
          payMethod: failure === undefined ? "" : paymentName(failure, { modules, translate }),
          at: failure === undefined ? "" : format.instant(failure.at),
          reason: cause === null ? "" : messages.vocabulary.failureCause[cause],
          suspendOn: suspendOn === null ? "" : format.day(suspendOn),
        };
      },
    };
  }),
  ChargeAhead: Effect.fnUntraced(function* ({ invoiceId }) {
    const {
      facts,
      invoices: [invoice],
    } = yield* aboutPayable({ payableId: invoiceId });
    const day = Invoices.nextCharge(invoice, yield* Office);
    const [method] = yield* ofAccount(invoice.customerId)(Payments.methodsFor(invoice));
    // It may have been moved or paid, and the payment method removed, before the mail is written.
    if (day === null || method === undefined) return yield* new NotFound();
    return {
      facts: (wording) => ({
        ...facts(wording),
        day: wording.format.day(day),
        payMethod: method.label,
        description: method.label,
      }),
    };
  }),
  ChargeImpossible: aboutPayable,
  PayMethodEnding: Effect.fnUntraced(function* ({ payMethodId: id }) {
    const { read } = yield* Database;
    const { customerId, endingTold, expires, label } = yield* asked(read.query.payMethods.findFirst({ where: { id } }));
    // One whose end the bank has moved meanwhile does not end any more.
    if (!endingTold || expires === null) return yield* new NotFound();
    const { href: link } = yield* Site.payMethodsPage("customer", customerId);
    return {
      facts: ({ format }) => ({
        payMethod: label,
        description: label,
        validUntil: format.month(CalendarDate.make(`${expires}-01`)),
        link,
      }),
    };
  }),
  PayMethodWanted: Effect.fnUntraced(function* ({ payMethods: ids }) {
    const { read } = yield* Database;
    const methods = yield* read.query.payMethods.findMany({
      columns: { customerId: true, label: true },
      where: { id: { in: [...ids] } },
      orderBy: { position: "asc", id: "asc" },
    });
    // Whoever has removed them since is not asked for another one.
    if (!Array.isReadonlyArrayNonEmpty(methods)) return yield* new NotFound();
    const { href: link } = yield* Site.payMethodsPage("customer", methods[0].customerId);
    return {
      facts: ({ format }) => ({ payMethod: format.list(Array.map(methods, Struct.get("label"))), link }),
    };
  }),
  PaymentReminder: Effect.fnUntraced(function* ({ invoices: ids, payableId, templateId }) {
    const { read } = yield* Database;
    const { today } = yield* Office;
    const invoices = yield* read.query.invoices.findMany({
      where: { id: { in: [...ids] }, status: "unpaid" },
      with: withMoney,
      orderBy: { dueOn: "asc", id: "asc" },
    });
    if (!Array.isReadonlyArrayNonEmpty(invoices)) return yield* new NotFound();
    const [{ customer, dueOn, hold }] = invoices;
    const transfer = payableId === null ? null : yield* transferOf(payableId, customer.id);
    const link = payableId === null ? "" : (yield* Payables.pageOf({ id: payableId })).href;
    return {
      template: yield* chosenTemplate(templateId),
      facts: (wording) => {
        const { format } = wording;
        return {
          invoice: namedInvoices(wording, ...invoices),
          balance: format.money(money(Payables.balanceOf(invoices), customer.money)),
          dueOn: format.day(dueOn),
          daysLate: dueOn < today ? format.days(daysUntil(dueOn, today)) : "",
          awaitedUntil: hold?._tag === "Promise" ? format.day(hold.until) : "",
          transfer: transfer === null ? "" : transfer(wording).transfer,
          link,
        };
      },
    };
  }),
  PaymentRequested: Effect.fnUntraced(function* ({ payableId }) {
    const { facts, invoices } = yield* aboutPayable({ payableId });
    const transfer = yield* transferOf(payableId, invoices[0].customerId);
    return { facts: (wording) => ({ ...facts(wording), ...transfer(wording) }) };
  }),
  PaymentShared: Effect.fnUntraced(function* ({ link, linkId }) {
    const { facts } = yield* aboutPayable({ payableId: linkId });
    const { customer, note, until } = yield* aboutLink(linkId);
    return {
      facts: (wording) => ({
        ...facts(wording),
        customer: customer.name,
        message: note,
        validUntil: wording.format.day(until),
        link,
      }),
    };
  }),
  MethodRequested: Effect.fnUntraced(function* ({ link, linkId: id }) {
    const { read } = yield* Database;
    // The link may be used up, taken back or replaced before the mail is written.
    const { customer, jointPayment, until } = yield* asked(
      read.query.methodLinks.findFirst({
        where: { id, keptAt: { isNull: true } },
        with: { customer: { with: { money: true } }, jointPayment: { with: { invoices: true } } },
      }),
    );
    const invoices = Array.filter(jointPayment?.invoices ?? [], Payables.isOpen);
    const balance = Payables.balanceOf(invoices);
    return {
      facts: (wording) => ({
        customer: customer.name,
        invoice: namedInvoices(wording, ...invoices),
        balance: balance > 0 ? wording.format.money(money(balance, customer.money)) : "",
        validUntil: wording.format.day(until),
        link,
      }),
    };
  }),
  PaymentReceipt: Effect.fnUntraced(function* ({ payableId }) {
    const { read } = yield* Database;
    const customer = yield* asked(
      read.query.customers.findFirst({
        where: { id: yield* Payables.ownerOf(payableId) },
        columns: { id: true, name: true },
        with: { money: true },
      }),
    );
    const invoices = yield* Payables.invoicesOf(payableId, customer.id);
    const total = money(Amount.sumAll(Array.map(invoices, Struct.get("payable"))), customer.money);
    return {
      facts: (wording) => ({
        customer: customer.name,
        invoice: namedInvoices(wording, ...invoices),
        total: wording.format.money(total),
      }),
    };
  }),
  PaymentRefunded: Effect.fnUntraced(function* ({ refundId: id, ...returned }) {
    const { read } = yield* Database;
    const refund = yield* asked(
      read.query.transactions.findFirst({ where: { id }, columns: { gateway: true, method: true } }),
    );
    const { facts } = yield* aboutReturn(returned);
    const way = yield* wayOf(refund);
    return { facts: (wording) => ({ ...facts(wording), ...way(wording) }) };
  }),
  PaymentCredited: aboutReturn,
  PaymentRecorded: aboutMoney,
  PayoutRecorded: aboutMoney,
  CreditChanged: Effect.fnUntraced(function* ({ amount, customerId: id, reason }) {
    const { read } = yield* Database;
    const { credit, money: currency } = yield* asked(
      read.query.customers.findFirst({ where: { id }, columns: { credit: true }, with: { money: true } }),
    );
    const { href: link } = yield* Effect.provideService(Site.creditPage, Site.Within, id);
    return {
      facts: ({ format }) => ({
        amount: format.money(amount),
        reason,
        credit: format.money(money(credit, currency)),
        link,
      }),
    };
  }),
  CreditNoteIssued: aboutCorrection,
  DebitNoteIssued: aboutCorrection,
  ServiceWelcome: Effect.fnUntraced(function* ({ serviceId }) {
    const { service, facts } = yield* aboutAccess(...LiveServiceStatus.literals)(serviceId);
    return { template: service.product?.welcome ?? undefined, facts };
  }),
  ServicePassword: Effect.fnUntraced(function* ({ link, serviceId, until }) {
    const { factsOf } = yield* aboutService(...LiveServiceStatus.literals)(serviceId);
    return {
      facts: (wording) => ({ ...factsOf(wording), until: wording.format.instantWithZone(until), link }),
    };
  }),
  ForwardRequested: Effect.fnUntraced(function* ({ consentId, link }) {
    const { read } = yield* Database;
    const { now } = yield* Office;
    // What was asked for may be taken back before the mail is written.
    const { customer, forwards, until } = yield* asked(
      read.query.forwardConsents.findFirst({
        where: { id: consentId, until: { gt: now }, agreedAt: { isNull: true }, forwards: true },
        with: {
          customer: { columns: { name: true } },
          forwards: { with: { domain: { columns: { name: true } }, service: { columns: { domain: true } } } },
        },
      }),
    );
    return {
      facts: ({ format }) => ({
        customer: customer.name,
        mailbox: format.list(ForwardConsents.addressesOf(forwards)),
        validUntil: format.instantWithZone(until),
        link,
      }),
    };
  }),
  PassGiven: Effect.fnUntraced(function* ({ link, passId }) {
    const { read } = yield* Database;
    const { now } = yield* Office;
    // It may be taken back before the mail is written.
    const { service, until } = yield* asked(
      read.query.passes.findFirst({
        where: { id: passId, until: { gt: now } },
        with: { service: { columns: { id: true }, with: { customer: { columns: { name: true } } } } },
      }),
    );
    const { factsOf } = yield* aboutService(...RunningServiceStatus.literals)(service.id);
    return {
      facts: (wording) => ({
        ...factsOf(wording),
        customer: service.customer.name,
        validUntil: wording.format.instantWithZone(until),
        link,
      }),
    };
  }),
  MailboxSettings: Effect.fnUntraced(function* ({ address, serviceId }) {
    const { service } = yield* aboutService(...RunningServiceStatus.literals)(serviceId);
    return { facts: () => ({ mailbox: address, server: service.server?.hostname ?? "" }) };
  }),
  ServiceSuspended: Effect.fnUntraced(function* ({ serviceId }) {
    const { service, factsOf } = yield* aboutService("suspended")(serviceId);
    const { resumesOn, suspension } = service;
    return {
      facts: (wording) => ({
        ...factsOf(wording),
        reason: suspension === null ? "" : Suspension.match(suspension, wording.messages.suspension),
        resumesOn: resumesOn === null ? "" : wording.format.day(resumesOn),
      }),
    };
  }),
  SuspendedUnpaid: Effect.fnUntraced(function* ({ serviceId }) {
    const { settings } = yield* Office;
    const { facts, first, invoices } = yield* aboutDebt(serviceId);
    // Of several, each is sent by itself, as its page says.
    const transfer = invoices.length === 1 ? yield* transferOf(first.id, first.customerId) : null;
    return {
      facts: (wording) => ({
        ...facts(wording),
        dueOn: wording.format.day(first.dueOn),
        transfer: transfer === null ? "" : transfer(wording).transfer,
        event: settings.unsuspendWhenPaid ? wording.messages.mail.runsOncePaid : "",
      }),
    };
  }),
  ServiceUnsuspended: ({ serviceId }) =>
    Effect.map(aboutService(...RunningServiceStatus.literals)(serviceId), ({ factsOf }) => ({ facts: factsOf })),
  ServiceMoved: Effect.fnUntraced(function* ({ serviceId }) {
    const { service, factsOf } = yield* aboutService(...RunningServiceStatus.literals)(serviceId);
    const way = placeIn(service, yield* wayIn(service));
    return { facts: (wording) => ({ ...factsOf(wording), ...way }) };
  }),
  ServiceChanged: Effect.fnUntraced(function* ({ serviceId }) {
    const { service, factsOf } = yield* aboutService(...RunningServiceStatus.literals)(serviceId);
    const price = yield* priceOf(service);
    return {
      facts: (wording) => ({
        ...factsOf(wording),
        price: price(wording),
        cycle: wording.messages.vocabulary.cycle[service.cycle],
      }),
    };
  }),
  ChangeDropped: Effect.fnUntraced(function* ({ serviceId, upgradeId }) {
    const { read } = yield* Database;
    const { factsOf } = yield* aboutService(...RunningServiceStatus.literals)(serviceId);
    const name = { columns: { name: true } } as const;
    const { previousCycle, previousProduct, previousQuantity, ...wanted } = yield* asked(
      read.query.upgrades.findFirst({
        where: { id: upgradeId, serviceId },
        with: { product: name, previousProduct: name },
      }),
    );
    const change = {
      from: { product: previousProduct.name, cycle: previousCycle, quantity: previousQuantity },
      to: { ...Struct.pick(wanted, ["cycle", "quantity"]), product: wanted.product.name },
    };
    return { facts: (wording) => ({ ...factsOf(wording), event: changeName(wording, change) }) };
  }),
  PricesChanged: Effect.fnUntraced(function* ({ changeId, customerId }) {
    const { settings } = yield* Office;
    const { day, items, reason, templateId } = yield* PriceChanges.toldOf(changeId, customerId);
    const taxedAs = yield* Taxes.ofDomains;
    const { whole } = payerFrom(items[0].customer, yield* Taxes.now);
    const says = yield* saysTaxes;
    const { link, ...way } = yield* pageOfThings(
      Array.flatMap(items, ({ service }) => (service === null ? [] : [service.id])),
      Array.flatMap(items, ({ domain }) => (domain === null ? [] : [domain.name])),
    );
    return {
      template: yield* chosenTemplate(templateId),
      ...way,
      facts: (wording) => {
        const { format, messages } = wording;
        const { invoice } = messages;
        const lines = Array.flatMap(items, ({ domain, months, next, now, service }) => {
          const line = (description: string, what: Taxable, cycle: Cycle | null) =>
            says.repriced(wording, description, { now: whole.due(now, what), next: whole.due(next, what), cycle });
          if (service !== null) {
            const description = namedFor(wording, wording.translate(itemName(service)), service);
            return [line(description, itemTaxable(service), service.cycle)];
          }
          if (domain === null) return [];
          const renewal = invoice.renewal(format.host(domain.name), format.count(months / 12));
          return [line(renewal, taxedAs(domain.name), null)];
        });
        return {
          day: format.day(day),
          items: itemsOf(lines, messages),
          lines,
          reason: wording.translate(reason),
          // Where they cannot cancel by themselves, there is no such page.
          event: settings.cancellation ? messages.mail.leavesBefore : "",
          link,
        };
      },
    };
  }),
  DiscountChanged: Effect.fnUntraced(function* ({ after, before, customerId }) {
    const taxedAs = yield* Taxes.ofDomains;
    const { domains, services, ...customer } = yield* Regrouping.regularOf(customerId);
    const taxation = yield* Taxes.now;
    const taxExempt = customer.group?.taxExempt ?? false;
    const [now, next] = [
      payerFrom({ ...customer, group: { taxExempt, discount: before } }, taxation),
      payerFrom({ ...customer, group: { taxExempt, discount: after } }, taxation),
    ];
    const says = yield* saysTaxes;
    // What there was may have ended meanwhile.
    const { link, ...way } = yield* pageOfThings(
      Array.map(services, Struct.get("id")),
      Array.map(domains, Struct.get("name")),
    );
    return {
      ...way,
      facts: (wording) => {
        const { format, messages } = wording;
        const line = (description: string, amount: Agreed, what: Taxable, cycle: Cycle | null) =>
          says.repriced(wording, description, {
            now: now.whole.due(amount, what),
            next: next.whole.due(amount, what),
            cycle,
          });
        const lines = [
          ...Array.map(
            Array.filter(services, ({ cycle }) => isRecurring(cycle)),
            (service) =>
              line(
                namedFor(wording, wording.translate(itemName(service)), service),
                service.recurringAmount,
                itemTaxable(service),
                service.cycle,
              ),
          ),
          ...Array.map(domains, ({ name, recurringAmount, years }) =>
            line(
              messages.invoice.renewal(format.host(name), format.count(years)),
              recurringAmount,
              taxedAs(name),
              null,
            ),
          ),
        ];
        return { items: itemsOf(lines, messages), lines, link };
      },
    };
  }),
  CyclesChanged: Effect.fnUntraced(function* ({ before, customerId, cycle }) {
    const services = yield* CycleChanges.toldOf(customerId, Array.map(before, Struct.get("serviceId")));
    // All of them have gone to somebody else meanwhile.
    if (!Array.isReadonlyArrayNonEmpty(services)) return yield* new NotFound();
    const { whole } = payerFrom(services[0].customer, yield* Taxes.now);
    const says = yield* saysTaxes;
    const { link, ...way } = yield* pageOfThings(Array.map(services, Struct.get("id")), []);
    return {
      ...way,
      facts: (wording) => {
        const { format, messages } = wording;
        const cycles = messages.vocabulary.cycle;
        const lines = Array.flatMap(services, (service) =>
          Array.map(
            Array.filter(before, ({ serviceId }) => serviceId === service.id),
            ({ begins, cycle: former, price }) => {
              const what = itemTaxable(service);
              return {
                description: namedFor(wording, wording.translate(itemName(service)), service),
                amount: messages.mail.anotherCycle({
                  now: priceWithTerm(wording, whole.due(price, what), former),
                  next: says.whole(wording, whole.due(service.recurringAmount, what), cycle),
                  begins: begins === null ? null : format.day(begins),
                }),
              };
            },
          ),
        );
        return { cycle: cycles[cycle], items: itemsOf(lines, messages), lines, link };
      },
    };
  }),
  UsageWarning: Effect.fnUntraced(function* ({ meterId, percent }) {
    const { read } = yield* Database;
    const meter = yield* asked(read.query.meters.findFirst({ where: { id: meterId, endsOn: { isNull: true } } }));
    const { service, factsOf } = yield* aboutService(...LiveServiceStatus.literals)(meter.serviceId);
    const statement = yield* ofAccount(service.customerId)(Metering.toDate(meter));
    return {
      facts: (wording) => ({
        ...factsOf(wording),
        metric: wording.messages.vocabulary.metric[meter.metric],
        share: wording.format.rate(Rate.Rate.make((percent * Rate.whole) / 100)),
        used: usedText(wording, meter.metric, statement.used ?? Quantity.make(0)),
        included: usedText(wording, meter.metric, statement.included),
      }),
    };
  }),
  UsageLimitReached: Effect.fnUntraced(function* ({ serviceId }) {
    const { service, factsOf } = yield* aboutService(...LiveServiceStatus.literals)(serviceId);
    const { usageLimit } = service;
    // The customer may have thought better of it.
    if (usageLimit === null) return yield* new NotFound();
    const { cost } = yield* ofAccount(service.customerId)(Metering.overview(serviceId));
    const says = yield* saysTaxes;
    return {
      facts: (wording) => ({
        ...factsOf(wording),
        amount: says.written(wording, cost),
        limit: says.written(wording, { ...cost, amount: usageLimit.amount }),
      }),
    };
  }),
  CancellationReceived: Effect.fnUntraced(function* ({ requestId }) {
    const { facts } = yield* aboutEnding(requestId);
    return { facts: (wording) => Struct.omit(facts(wording), ["reason"]) };
  }),
  ServiceEnding: Effect.fnUntraced(function* ({ requestId }) {
    const { facts, isAhead } = yield* aboutEnding(requestId);
    // One that has come has a mail of its own.
    if (!isAhead) return yield* new NotFound();
    return { facts };
  }),
  ServiceKept: Effect.fnUntraced(function* ({ serviceId }) {
    const { service, factsOf } = yield* aboutService(...LiveServiceStatus.literals)(serviceId);
    // It may be to end once more by now.
    if ((yield* Endings.openOf(serviceId)) !== undefined) return yield* new NotFound();
    const renewal = yield* renewalOf(service);
    return { facts: (wording) => ({ ...factsOf(wording), ...renewal(wording) }) };
  }),
  LastDayAhead: Effect.fnUntraced(function* ({ serviceId }) {
    const { read } = yield* Database;
    const { service, factsOf } = yield* aboutService(...LiveServiceStatus.literals)(serviceId);
    const { endsOn, productId } = service;
    // Staff may have taken the day away meanwhile.
    if (endsOn === null) return yield* new NotFound();
    const other =
      productId === null
        ? undefined
        : yield* read.query.productUpgrades.findFirst({ where: { productId, by: "customer" }, columns: { by: true } });
    const change = other === undefined ? "" : (yield* Site.planPage(serviceId)).href;
    const until = yield* deletedOn(service, endsOn);
    return {
      facts: (wording) => ({
        ...factsOf(wording),
        endsOn: wording.format.day(endsOn),
        until: until(wording),
        change,
      }),
    };
  }),
  CertificateEnding: Effect.fnUntraced(function* ({ serviceId, validUntil }) {
    const { service, factsOf } = yield* aboutService(...RunningServiceStatus.literals)(serviceId);
    const seen = yield* Hosted.staffOfService(serviceId);
    // It may have been renewed, or another name have come, before the mail is written.
    const isStill =
      seen?.domain === service.domain &&
      seen.certificate._tag === "Shown" &&
      DateTime.Equivalence(seen.certificate.validUntil, validUntil);
    if (!isStill) return yield* new NotFound();
    return { facts: (wording) => ({ ...factsOf(wording), validUntil: wording.format.instantWithZone(validUntil) }) };
  }),
  CertificateWanted: Effect.fnUntraced(function* ({ serviceId }) {
    const { factsOf } = yield* aboutService(...RunningServiceStatus.literals)(serviceId);
    const { href: link } = yield* Site.certificatePage(serviceId);
    return { facts: (wording) => ({ ...factsOf(wording), link }) };
  }),
  CertificateProof: (message) => aboutCertificate(message),
  CertificateIssued: ({ website, ...message }) => aboutCertificate(message, website),
  CertificateRefused: (message) => aboutCertificate(message),
  DeletionAhead: Effect.fnUntraced(function* ({ serviceId }) {
    const { facts, service } = yield* aboutDebt(serviceId);
    const until = yield* Ahead.deletionOf(service);
    // It may have been put off before the mail is written.
    if (until === null) return yield* new NotFound();
    return { facts: (wording) => ({ ...facts(wording), until: wording.format.day(until) }) };
  }),
  ServiceDeletedSoon: Effect.fnUntraced(function* ({ serviceId }) {
    const { factsOf, service } = yield* aboutService("terminated", "cancelled")(serviceId);
    const { keptUntil } = service;
    // Staff may have had it go on, or have deleted it already.
    if (keptUntil === null) return yield* new NotFound();
    return { facts: (wording) => ({ ...factsOf(wording), until: wording.format.day(keptUntil) }) };
  }),
  // A product can have a farewell of its own, which is written with the same words as its welcome.
  ServiceEnded: Effect.fnUntraced(function* ({ serviceId }) {
    const { service, facts } = yield* aboutAccess("terminated", "cancelled")(serviceId);
    const { keptUntil } = service;
    return {
      template: service.product?.farewell ?? undefined,
      facts: (wording, reader) => ({
        ...facts(wording, reader),
        until: keptUntil === null ? "" : wording.format.day(keptUntil),
      }),
    };
  }),
  // Whoever has given something away hears of it as it was then, also when the mail is sent again.
  HoldingsGiven: ({ domains, named }) =>
    Effect.map(handedOver(named, domains), (names) => ({ facts: (wording) => ({ holdings: names(wording) }) })),
  HoldingsTaken: Effect.fnUntraced(function* (holdings) {
    const names = yield* namesOf(holdings);
    const { href: link } = yield* Site.productsPage;
    return { facts: (wording) => ({ holdings: names(wording), link }) };
  }),
  DomainRegistered: aboutDomain,
  TransferCodeMissing: aboutDomain,
  DomainTransferBegun: aboutDomain,
  DomainTransferred: aboutDomain,
  DomainTransferFailed: aboutTransfer,
  DomainTransferStopped: aboutTransfer,
  DomainRenewed: aboutDomain,
  DomainOffered: Effect.fnUntraced(function* ({ domainId: id, until }) {
    const { read } = yield* Database;
    // It may be taken back before the mail is written.
    const { domain } = yield* asked(
      read.query.domainOffers.findFirst({
        where: { domainId: id, until },
        with: { domain: { columns: { name: true, expiresOn: true }, with: { customer: { columns: { name: true } } } } },
      }),
    );
    const { href: link } = yield* Site.offeredDomainPage(id);
    return {
      facts: ({ format }) => ({
        domain: format.host(domain.name),
        customer: domain.customer.name,
        expiresOn: domain.expiresOn === null ? "" : format.day(domain.expiresOn),
        until: format.day(until),
        link,
      }),
    };
  }),
  DomainOfferDeclined: ({ domainId, invited }) =>
    Effect.map(aboutDomain({ domainId }), ({ facts }) => ({
      facts: (wording) => ({ domain: facts(wording).domain, invited }),
    })),
  TransferCodeSent: Effect.fnUntraced(function* ({ domainId: id, link }) {
    const { read } = yield* Database;
    // It may be taken back before the mail is written.
    const { domain, until } = yield* asked(
      read.query.codeLinks.findFirst({ where: { domainId: id }, with: { domain: { columns: { name: true } } } }),
    );
    return {
      facts: ({ format }) => ({ domain: format.host(domain.name), validUntil: format.day(until), link }),
    };
  }),
  DomainOrdered: Effect.fnUntraced(function* ({ domainId: id, link }) {
    // It may be done or taken back before the mail is written.
    const { domain, until, work } = yield* Effect.filterOrFail(
      DomainWork.openOrderOf({ domainId: id }),
      Predicate.isNotNull,
      () => new NotFound(),
    );
    const { order, setup } = yield* ofAccount(domain.customerId)(
      Effect.flatMap(Domains.domainFrom(id), (ordered) =>
        Effect.all({ order: DomainOrders.contentOf(ordered, work), setup: DomainOrders.setupOf(ordered, work) }),
      ),
    );
    return {
      facts: (wording) => ({
        todo: orderTitle(wording, order),
        items: valuesOf(
          Array.map(
            [...orderFacts(wording, order), ...(setup === null ? [] : setupFacts(wording, setup))],
            ([label, value]) => ({ label, value }),
          ),
          wording.messages,
        ),
        validUntil: wording.format.day(until),
        link,
      }),
    };
  }),
  DomainFree: ({ name }) =>
    Effect.map(Site.searchPage(name), ({ href: link }) => ({
      facts: ({ format }) => ({ domain: format.host(name), link }),
    })),
  DomainExpiring: aboutExpiry(...LiveDomainStatus.literals),
  DomainExpired: aboutExpiry(...LiveDomainStatus.literals),
  DomainEnded: aboutExpiry("expired"),
  TicketOpened: aboutTicket,
  TicketReplied: aboutTicket,
  TicketLink: aboutTicketLink,
  TicketFee: aboutFee,
  TicketClosed: ({ asksOpinion, ticketId }) =>
    Effect.map(aboutClosed(ticketId), ({ factsOf, ticket }) => ({
      ticket,
      facts: (_, reader) => {
        const facts = factsOf(reader);
        return { ...facts, opinion: asksOpinion ? facts.link : "" };
      },
    })),
  TicketOpinion: ({ ticketId }) =>
    Effect.map(aboutClosed(ticketId), ({ factsOf, ticket }) => ({ ticket, facts: (_, reader) => factsOf(reader) })),
  MailRefused: ({ reason, subject }) =>
    Effect.succeed({ facts: ({ messages }) => ({ subject, reason: messages.mail.refusal[reason] }) }),
  VersionReleased: Effect.fnUntraced(function* ({ versionId: id }) {
    const { read } = yield* Database;
    const { download, notes, number, publishedOn } = yield* asked(
      read.query.downloadVersions.findFirst({
        where: { id, keptUntil: { isNull: true } },
        with: { download: { columns: { id: true, title: true } } },
      }),
    );
    const { href: link } = yield* Site.downloadPage(download.id);
    const message = yield* drawnIn(notes);
    return {
      facts: ({ find, format, translate }) => ({
        file: translate(download.title),
        version: number ?? "",
        day: format.day(publishedOn),
        message: find(message)?.text ?? "",
        link,
      }),
    };
  }),
  IssueTold: Effect.fnUntraced(function* ({ updateId: id }) {
    const { read } = yield* Database;
    const { body, issue, status } = yield* asked(
      read.query.issueUpdates.findFirst({ where: { id }, with: { issue: true } }),
    );
    const { facts } = yield* aboutIssue(issue, body);
    return {
      facts: (wording) => ({
        ...facts(wording),
        status: wording.messages.vocabulary.issueStatus[status],
        // What is resolved has ended.
        until: status === "resolved" ? "" : momentIn(wording, issue.endsAt),
      }),
    };
  }),
  WorkAhead: Effect.fnUntraced(function* ({ issueId: id }) {
    const { read } = yield* Database;
    const { now } = yield* Office;
    const { updates, ...issue } = yield* asked(
      read.query.networkIssues.findFirst({
        where: { id, status: "scheduled", startsAt: { gt: now } },
        with: { updates: { columns: { body: true }, orderBy: { id: "desc" }, limit: 1 } },
      }),
    );
    const { facts } = yield* aboutIssue(issue, updates[0]?.body ?? {});
    return {
      facts: (wording) => ({
        ...facts(wording),
        at: momentIn(wording, issue.startsAt),
        until: momentIn(wording, issue.endsAt),
      }),
    };
  }),
  IssueSummary: Effect.fnUntraced(function* ({ issueId: id }) {
    const { read } = yield* Database;
    const { body, issue } = yield* asked(
      read.query.issueSummaries.findFirst({
        where: { issueId: id, publishedAt: { isNotNull: true } },
        with: { issue: true },
      }),
    );
    return yield* aboutIssue(issue, body);
  }),
  StockWaitInvited: Effect.fnUntraced(function* ({ link, productId, validUntil }) {
    const { read } = yield* Database;
    const { name } = yield* asked(read.query.products.findFirst({ where: { id: productId } }));
    return {
      facts: ({ format, translate }) => ({
        product: translate(name),
        validUntil: format.instantWithZone(validUntil),
        link,
      }),
    };
  }),
  StockArrived: Effect.fnUntraced(function* ({ waitId }) {
    const { read } = yield* Database;
    const { keptUntil, product, quantity } = yield* asked(
      read.query.stockWaits.findFirst({ where: { id: waitId }, with: { product: { with: { group: true } } } }),
    );
    // By now it may be ordered already.
    if (keptUntil === null || product.group === null || product.slug === null) return yield* new NotFound();
    const { href } = yield* Site.keptStockPage({ group: product.group.slug, product: product.slug }, waitId);
    return {
      facts: (wording) => ({
        product: counted(wording, wording.translate(product.name), quantity),
        until: wording.format.instantWithZone(keptUntil),
        link: href,
      }),
    };
  }),
  FollowerInvited: ({ language, link, validUntil }) =>
    Effect.succeed({
      language,
      facts: ({ format }) => ({ validUntil: format.instantWithZone(validUntil), link }),
    }),
  QuoteDelivered: aboutOpenQuote,
  QuoteShared: Effect.fnUntraced(function* (which) {
    const { facts, quote } = yield* aboutOpenQuote(which);
    return {
      facts: (wording, reader) => ({
        ...facts(wording, reader),
        customer: quote.buyer.name,
        message: quote.notes,
      }),
    };
  }),
  QuoteEnding: aboutOpenQuote,
  QuoteAccepted: Effect.fnUntraced(function* ({ quoteId: id }) {
    const { read } = yield* Database;
    const { own: quote } = yield* Quotes.find(id);
    const { depositInvoice, invoice } = yield* asked(
      read.query.quotes.findFirst({ where: { id, stage: "accepted" }, with: { depositInvoice: true, invoice: true } }),
    );
    if (invoice === null) return yield* new NotFound();
    const first = depositInvoice ?? invoice;
    const { href: link } = yield* Site.invoicePage(first.id);
    return {
      facts: (wording) => {
        const { format } = wording;
        const ofDeposit =
          depositInvoice === null
            ? { deposit: "", rest: "", restOn: "" }
            : {
                deposit: format.money(money(depositInvoice.total, quote.currency)),
                rest: format.money(money(invoice.total, quote.currency)),
                restOn: format.day(invoice.dueOn),
              };
        return { ...termsOf(quote, wording), ...ofDeposit, dueOn: format.day(first.dueOn), link };
      },
    };
  }),
  QuoteMessage: Effect.fnUntraced(function* ({ messageId }) {
    const { admin, message, quote } = yield* aboutQuoteMessage(messageId);
    const { settings } = yield* Office;
    const linkFor = yield* quotePageFor(quote.id);
    const passage = yield* drawn(message, { isOwn: true });
    return {
      facts: (_, reader) => ({
        quote: quote.number,
        subject: quote.subject,
        actor: admin?.name ?? settings.companyName,
        message: passage,
        link: linkFor(reader),
      }),
    };
  }),
  ProjectMessage: Effect.fnUntraced(function* ({ messageId }) {
    const { admin, message, project } = yield* aboutProjectMessage(messageId);
    const { settings } = yield* Office;
    const { href: link } = yield* Site.projectPage(project.id);
    const passage = yield* drawn(message, { isOwn: true });
    return {
      facts: () => ({ project: project.title, actor: admin?.name ?? settings.companyName, message: passage, link }),
    };
  }),
  TaskWaiting: Effect.fnUntraced(function* ({ taskId: id }) {
    const { read } = yield* Database;
    const { dueOn, project, title } = yield* asked(
      read.query.projectTasks.findFirst({
        where: { id, isForCustomer: true, doneAt: { isNull: true } },
        with: { project: { columns: { id: true, title: true } } },
      }),
    );
    const { href: link } = yield* Site.taskPage(project.id, id);
    return {
      facts: ({ format }) => ({
        project: project.title,
        task: title,
        dueOn: dueOn === null ? "" : format.day(dueOn),
        link,
      }),
    };
  }),
  TaskAnswered: Effect.fnUntraced(function* ({ messageId }) {
    const { answer, message, project } = yield* aboutProjectMessage(messageId);
    if (answer === null) return yield* new NotFound();
    const { href: link } = yield* Site.projectPage(project.id);
    return {
      facts: ({ format, messages: { objection, vocabulary } }) => ({
        project: project.title,
        task: answer.task,
        event: vocabulary.taskAnswer[answer.isConfirmed ? "confirmed" : "returned"],
        details: Array.join(
          [
            ...Array.map(answer.checklist, ({ isTicked, text }) => `${isTicked ? "✓" : "–"} ${text}`),
            ...(answer.wishedFor === null
              ? []
              : [objection.fact(vocabulary.taskAnswer.wishedFor, format.instantWithZone(answer.wishedFor))]),
          ],
          "\n",
        ),
        message,
        link,
      }),
    };
  }),
  CommissionPaid: ({ amount }) => Effect.succeed({ facts: ({ format }) => ({ amount: format.money(amount) }) }),
  PayoutRequested: ({ account, amount }) =>
    Effect.succeed({ facts: ({ format }) => ({ amount: format.money(amount), ...account }) }),
  PayoutSent: ({ account, amount, reference }) =>
    Effect.succeed({
      facts: ({ format }) => ({ holder: "", ending: "", ...account, amount: format.money(amount), reference }),
    }),
  PayoutDeclined: ({ amount, reason }) =>
    Effect.succeed({ facts: ({ format }) => ({ amount: format.money(amount), reason }) }),
  AffiliateTerms: Effect.fnUntraced(function* ({ affiliateId, startsOn }) {
    const { read } = yield* Database;
    const { customerId } = yield* asked(read.query.affiliates.findFirst({ where: { id: affiliateId } }));
    const { commission, recurring } = yield* ofAccount(customerId)(
      Effect.flatMap(Affiliates.termsOn(startsOn), ({ usual }) => OwnAffiliate.told(usual)),
    );
    const { href: link } = yield* Site.affiliatePage;
    return {
      facts: ({ format, messages: { vocabulary } }) => ({
        startsOn: format.day(startsOn),
        commission: commission._tag === "Share" ? format.rate(commission.rate) : format.money(commission.amount),
        commissionFor: vocabulary.commissionFor[recurring ? "every" : "first"],
        link,
      }),
    };
  }),
  AffiliateMonthly: Effect.fnUntraced(function* ({ affiliateId, span }) {
    const { earned, maturing, paidOut, payable, referred } = yield* Affiliates.figuresOf(affiliateId, span);
    const { href: link } = yield* Site.affiliatePage;
    return {
      facts: ({ format }) => ({
        period: format.span(span),
        referred: format.number(referred),
        earned: format.money(earned),
        paidOut: format.money(paidOut),
        payable: format.money(payable),
        maturing: format.money(maturing),
        link,
      }),
    };
  }),
  Statement: Effect.fnUntraced(function* ({ customerId, span }) {
    const { closing } = yield* ofAccount(customerId)(Books.statement(span));
    const { href } = yield* Site.statementPage(span);
    return { facts: ({ format }) => ({ period: format.span(span), closing: format.money(closing), link: href }) };
  }),
  TaxIdUnknown: Effect.fnUntraced(function* ({ checkId: id }) {
    const { read } = yield* Database;
    const { customer, number } = yield* asked(
      read.query.taxIdChecks.findFirst({ where: { id }, with: { customer: true } }),
    );
    const isStill =
      Option.isNone(confirmed(customer)) &&
      Option.exists(readTaxId(customer.taxId, customer.address?.country ?? null), ({ text }) => text === number);
    if (!isStill) return yield* new NotFound();
    const { href: link } = yield* Site.profilePage;
    return { facts: () => ({ taxId: customer.taxId, link }) };
  }),
  StaffNewOrder: Effect.fnUntraced(function* ({ orderId }) {
    const { factsOf, thingsOf } = yield* findOrder(orderId);
    const { href: link } = yield* Site.staffOrderPage(orderId);
    return { facts: (wording) => ({ ...factsOf(wording), ...thingsOf(wording), link }) };
  }),
  StaffTicket: ({ replyId }) => aboutTicketForStaff(replyId),
  StaffHeldMail: ({ replyId }) => aboutTicketForStaff(replyId),
  StaffAssignment: Effect.fnUntraced(function* ({ activityId, ticketId }) {
    const { facts, ticket } = yield* aboutTicketForStaff(yield* lastReplyOf(ticketId));
    const { event, note } = yield* findGiving(activityId);
    const details = Predicate.isNull(note) ? "" : yield* passageOf(note);
    return { ticket, facts: (wording) => ({ ...facts(), actor: giverIn(wording, event), details }) };
  }),
  StaffWork: Effect.fnUntraced(function* ({ activityId, kind }) {
    const { event } = yield* findGiving(activityId);
    const { href: link } = yield* Site.staffWorkPage(kind);
    const { activity } = event;
    return {
      facts: (wording) => ({
        actor: giverIn(wording, event),
        task: wording.messages.vocabulary.queueKind[kind],
        subject: activity._tag === "WorkAssigned" ? activity.subject : "",
        link,
      }),
    };
  }),
  StaffReplyDue: Effect.fnUntraced(function* ({ dueAt, replyId }) {
    const { facts, ticket } = yield* aboutTicketForStaff(replyId);
    // The whole department is told, whoever takes care of the ticket.
    return {
      ticket: { ...ticket, assigneeId: null },
      facts: ({ format }) => ({ ...facts(), dueBy: format.instantWithZone(dueAt) }),
    };
  }),
  StaffTicketRule: Effect.fnUntraced(function* ({ rule, ticketId }) {
    const { facts, ticket } = yield* aboutTicketForStaff(yield* lastReplyOf(ticketId));
    // The whole department is told, whoever takes care of the ticket.
    return { ticket: { ...ticket, assigneeId: null }, facts: () => ({ ...facts(), rule }) };
  }),
  StaffTicketPlan: Effect.fnUntraced(function* ({ ticketId }) {
    const { facts, ticket } = yield* aboutTicketForStaff(yield* lastReplyOf(ticketId));
    return { ticket: { ...ticket, assigneeId: null }, facts };
  }),
  StaffAnswerUnsent: Effect.fnUntraced(function* ({ rule, ticketId }) {
    const { facts, ticket } = yield* aboutTicketForStaff(yield* lastReplyOf(ticketId));
    return {
      ticket: { ...ticket, assigneeId: null },
      facts: ({ messages }) => ({ ...facts(), reason: messages.rule[rule] }),
    };
  }),
  StaffTicketNews: Effect.fnUntraced(function* ({ activityId: id, replyId, ticketId }) {
    const { read } = yield* Database;
    const { department, number, subject, ...ticket } = yield* asked(
      read.query.tickets.findFirst({ where: { id: ticketId }, with: { department: true } }),
    );
    const event = yield* asked(read.query.activities.findFirst({ where: { id }, with: Logs.whoActed }));
    const { href: link } = yield* Site.staffTicketPage(ticketId);
    const message = Predicate.isNull(replyId) ? "" : yield* passageOf((yield* findReply(replyId, "for staff")).reply);
    const tell = yield* telling;
    return {
      ticket: subjectFrom({ ...ticket, department, number, subject }, replyId),
      facts: (wording) => ({
        actor: Logs.nameOf(event) ?? wording.messages.vocabulary.actorKind[event.actor],
        event: tell(wording, event.activity),
        ticket: number,
        subject,
        message,
        link,
      }),
    };
  }),
  StaffMention: Effect.fnUntraced(function* ({ replyId }) {
    const { reply, subject: about, ticket } = yield* findReply(replyId, "for staff");
    const message = yield* passageOf(reply);
    const { href: link } = yield* Site.staffTicketPage(ticket.id);
    const { settings } = yield* Office;
    const actor = reply.admin?.name ?? settings.companyName;
    return { ticket: about, facts: () => ({ actor, ticket: ticket.number, subject: ticket.subject, message, link }) };
  }),
  StaffDelivery: Effect.fnUntraced(function* ({ deliveryId: id, state }) {
    const { read } = yield* Database;
    const { correction, invoice, invoiceId, steps } = yield* asked(
      read.query.deliveries.findFirst({
        where: { id },
        with: {
          invoice: { columns: { number: true }, with: { customer: { columns: { name: true } } } },
          correction: { columns: { kind: true, number: true } },
          steps: { columns: { detail: true }, where: { state }, orderBy: { at: "desc", id: "desc" }, limit: 1 },
        },
      }),
    );
    const { href: link } = yield* Site.staffInvoicePage(invoiceId);
    const activity = Activity.cases.DeliveryChanged.make({
      invoiceId,
      invoice: invoice.number ?? "",
      correction,
      state,
    });
    const tell = yield* telling;
    return {
      facts: (wording) => ({
        customer: invoice.customer.name,
        event: tell(wording, activity),
        reason: Array.head(steps).pipe(
          Option.flatMapNullishOr(({ detail }) => detail),
          Option.getOrElse(() => ""),
        ),
        link,
      }),
    };
  }),
  StaffClearance: Effect.fnUntraced(function* ({ clearanceId: id }) {
    const { read } = yield* Database;
    const { document, detail, invoice, invoiceId, system, until } = yield* asked(
      read.query.clearances.findFirst({
        where: { id },
        with: { invoice: { columns: { number: true }, with: { customer: { columns: { name: true } } } } },
      }),
    );
    const { href: link } = yield* Site.staffInvoicePage(invoiceId);
    const activity = Activity.cases.DocumentCleared.make({
      invoiceId,
      invoice: invoice.number ?? "",
      correction: document.kind === "invoice" ? null : { kind: document.kind, number: document.number },
      system: yield* Modules.nameOf(system),
      state: "refused",
    });
    const tell = yield* telling;
    return {
      facts: (wording) => ({
        customer: invoice.customer.name,
        event: tell(wording, activity),
        reason: detail ?? "",
        dueBy: until === null ? "" : wording.format.day(until),
        link,
      }),
    };
  }),
  StaffSupplierInvoice: Effect.fnUntraced(function* ({ supplierInvoiceId: id }) {
    const { read } = yield* Database;
    const { dueOn, files, issuedOn, kind, number, supplier, total } = yield* asked(
      read.query.supplierInvoices.findFirst({ where: { id }, with: { files: { orderBy: { id: "asc" } } } }),
    );
    const { href: link } = yield* Site.staffSupplierInvoicePage(id);
    return {
      facts: ({ format, messages: { document, vocabulary } }) => ({
        document: document.numbered(vocabulary.documentKind[kind], number),
        supplier,
        total: format.money(total),
        issuedOn: format.day(issuedOn),
        dueOn: dueOn === null ? "" : format.day(dueOn),
        link,
      }),
      files,
    };
  }),
  StaffDispute: Effect.fnUntraced(function* ({ disputeId }) {
    const { about, dueBy, reasonIn } = yield* aboutDispute(disputeId);
    return {
      facts: (wording) => ({
        ...about(wording),
        reason: reasonIn(wording),
        dueBy: dueBy === null ? "" : wording.format.instantWithZone(dueBy),
      }),
    };
  }),
  StaffDisputeDecided: Effect.fnUntraced(function* ({ disputeId, outcome }) {
    const { about } = yield* aboutDispute(disputeId);
    return {
      facts: (wording) => ({ ...about(wording), event: wording.messages.mail.disputeOutcome[outcome] }),
    };
  }),
  StaffRefundFailed: Effect.fnUntraced(function* ({ reason, refund, transactionId: id }) {
    const { read } = yield* Database;
    const { customer, gateway, reference } = yield* asked(
      read.query.transactions.findFirst({
        where: { id },
        columns: { gateway: true, reference: true },
        with: { customer: { columns: { name: true } } },
      }),
    );
    const { href: link } = yield* Site.staffTransactionPage(id);
    const activity = Activity.cases.RefundFailed.make({
      transactionId: id,
      gateway,
      payment: reference ?? "",
      refund,
      reason,
    });
    const tell = yield* telling;
    return {
      facts: (wording) => ({
        customer: customer.name,
        event: tell(wording, activity),
        link,
      }),
    };
  }),
  StaffProjectNews: Effect.fnUntraced(function* ({ activityId: id, projectId }) {
    const { read } = yield* Database;
    const { title } = yield* asked(
      read.query.projects.findFirst({ where: { id: projectId }, columns: { title: true } }),
    );
    const event = yield* asked(read.query.activities.findFirst({ where: { id }, with: Logs.whoActed }));
    const { href: link } = yield* Site.staffProjectPage(projectId);
    const tell = yield* telling;
    return {
      facts: (wording) => ({
        actor: Logs.nameOf(event) ?? wording.messages.vocabulary.actorKind[event.actor],
        event: tell(wording, event.activity),
        project: title,
        link,
      }),
    };
  }),
  StaffProfileChanged: Effect.fnUntraced(function* ({ changes, customerId: id }) {
    const { read } = yield* Database;
    const { name: customer } = yield* asked(read.query.customers.findFirst({ where: { id }, columns: { name: true } }));
    const { href: link } = yield* Site.staffCustomerPage(id);
    return {
      facts: ({ messages }) => ({
        customer,
        changes: valuesOf(
          Array.map(changes, ({ after, before, field }) => ({
            label: messages.vocabulary.profileField[field],
            value: messages.mail.changed(before || "–", after || "–"),
          })),
          messages,
        ),
        link,
      }),
    };
  }),
  StaffDataRequest: Effect.fnUntraced(function* (message) {
    const { facts, request } = yield* aboutDataRequest(message);
    const { href: link } = yield* Site.staffDataRequestPage(request.id);
    const words = yield* drawn(request.words, { isOwn: false });
    return { facts: (wording) => ({ ...facts(wording), message: words, link }) };
  }),
  StaffFileReceived: Effect.fnUntraced(function* ({ fileId: id }) {
    const { read } = yield* Database;
    const { customer, title } = yield* asked(
      read.query.customerFiles.findFirst({
        where: { id },
        columns: { title: true },
        with: { customer: { columns: { id: true, name: true } } },
      }),
    );
    const { href: link } = yield* Site.staffFilesPage(customer.id);
    return { facts: () => ({ customer: customer.name, file: title, link }) };
  }),
  StaffProjectMention: Effect.fnUntraced(function* ({ messageId }) {
    const { admin, message, project } = yield* aboutProjectMessage(messageId);
    const { href: link } = yield* Site.staffProjectPage(project.id);
    const { settings } = yield* Office;
    const passage = yield* drawn(message, { isOwn: true });
    return {
      facts: () => ({ actor: admin?.name ?? settings.companyName, project: project.title, message: passage, link }),
    };
  }),
  StaffNoteMention: Effect.fnUntraced(function* ({ noteId }) {
    const { read } = yield* Database;
    const { admin, customer, text } = yield* asked(
      read.query.customerNotes.findFirst({
        where: { id: noteId },
        with: { customer: { columns: { id: true, name: true } }, admin: { columns: { name: true } } },
      }),
    );
    const { href: link } = yield* Site.staffNotesPage(customer.id);
    const { settings } = yield* Office;
    const message = yield* drawn(text, { isOwn: true });
    return { facts: () => ({ actor: admin?.name ?? settings.companyName, customer: customer.name, message, link }) };
  }),
  StaffDomains: Effect.fnUntraced(function* ({ day }) {
    const { read } = yield* Database;
    const found = yield* read.query.domainFindings.findMany({
      where: { toldOn: day },
      columns: { difference: true, side: true },
      with: { domain: { columns: { name: true } } },
      orderBy: { id: "asc" },
      limit: mostFindings + 1,
    });
    if (!Array.isReadonlyArrayNonEmpty(found)) return yield* new NotFound();
    const { href: link } = yield* Site.staffFindingsPage;
    const told = Array.take(found, mostFindings);
    const of = (side: FindingSide | null) => Array.filter(told, (one) => one.side === side);
    return {
      facts: (wording) => {
        const { format, messages } = wording;
        const { findings, item } = messages.mail;
        const below = (title: string, some: typeof told) =>
          some.length === 0
            ? []
            : [
                Array.join(
                  [
                    title,
                    ...Array.map(some, ({ difference, domain }) =>
                      item(format.host(domain.name), changeOf(difference, wording)),
                    ),
                  ],
                  "\n",
                ),
              ];
        const parts = [
          ...below(findings.open, of(null)),
          ...below(findings.taken, of("registrar")),
          ...(found.length > mostFindings ? [findings.more] : []),
        ];
        return { items: Array.join(parts, "\n\n"), link };
      },
    };
  }),
  StaffCancellation: Effect.fnUntraced(function* ({ serviceId }) {
    const { read } = yield* Database;
    const { endsOn, reason, service } = yield* asked(
      read.query.cancelRequests.findFirst({
        where: { serviceId, withdrawnOn: { isNull: true } },
        orderBy: { id: "desc" },
        with: { service: { with: { product: ofProduct, customer: ofName } } },
      }),
    );
    const { href: link } = yield* Site.staffServicePage(serviceId);
    return {
      facts: (wording) => ({
        customer: service.customer.name,
        product: calledIn(wording, service),
        domain: service.domain === null ? "" : wording.format.host(service.domain),
        endsOn: wording.format.day(endsOn),
        reason,
        link,
      }),
    };
  }),
  StaffContractWithdrawn: Effect.fnUntraced(function* ({ withdrawalId }) {
    const { factsOf, orderId } = yield* aboutWithdrawal(withdrawalId);
    const link = orderId === null ? "" : (yield* Site.staffOrderPage(orderId)).href;
    return { facts: (wording) => ({ ...factsOf(wording), link }) };
  }),
  StaffQuoteAnswered: Effect.fnUntraced(function* ({ quoteId, stage }) {
    const { own: quote, buyer } = yield* Quotes.find(quoteId);
    const { href: link } = yield* Site.staffQuotePage(quoteId);
    return {
      facts: ({ format, messages }) => ({
        quote: quote.number,
        subject: quote.subject,
        customer: buyer.name,
        event: messages.vocabulary.quoteStage[stage],
        total: format.money(money(quote.total, quote.currency)),
        link,
      }),
    };
  }),
  StaffQuoteMessage: Effect.fnUntraced(function* ({ messageId }) {
    const { message, quote, wish } = yield* aboutQuoteMessage(messageId);
    const passage = message === "" ? "" : yield* drawn(message, { isOwn: false });
    const { href: link } = yield* Site.staffQuotePage(quote.id);
    return {
      facts: ({ format, messages }) => {
        const { document, vocabulary } = messages;
        return {
          quote: quote.number,
          subject: quote.subject,
          customer: quote.customer?.name ?? quote.prospect?.name ?? "",
          event: wish === null ? "" : vocabulary.quoteWish[wish._tag],
          details:
            wish?._tag === "Change"
              ? valuesOf(
                  [
                    { label: document.description, value: wish.description },
                    { label: document.quantity, value: format.number(wish.quantity) },
                    ...(wish.on === null ? [] : [{ label: document.day, value: format.day(wish.on) }]),
                  ],
                  messages,
                )
              : "",
          message: passage,
          link,
        };
      },
    };
  }),
  StaffTodo: Effect.fnUntraced(function* ({ todoId: id }) {
    const { read } = yield* Database;
    const { about, dueOn, steps, text, title, work } = yield* asked(
      read.query.todos.findFirst({
        where: { id, doneAt: { isNull: true } },
        with: {
          steps: {
            where: { doneAt: { isNull: true } },
            columns: { title: true },
            with: { assignee: { columns: { name: true } } },
            orderBy: { position: "asc" },
          },
        },
      }),
    );
    const { href: link } = yield* Site.staffTodoPage(id);
    // Whoever has to do it reads it in any case. Who reads the log may not see what it is about.
    const isOpen = about === null || needsOfHit[about._tag] === needsOfMail.StaffTodo;
    const said = (words: string) => (isOpen ? words : Redacted.make(words));
    return {
      facts: (wording) => ({
        todo: said(todoTitle(wording, titleOf(title, work))),
        details: said(text),
        steps: Array.map(steps, (step) => ({ step: said(step.title), assignee: step.assignee?.name ?? "" })),
        dueOn: dueOn === null ? "" : wording.format.day(dueOn),
        link,
      }),
    };
  }),
  StaffSetup: Effect.fnUntraced(function* ({ serviceId: id }) {
    const { read } = yield* Database;
    // Whoever was quicker than the mail has set it up already.
    const service = yield* asked(
      read.query.services.findFirst({
        where: { id, status: "pending" },
        with: { product: ofProduct, customer: ofName },
      }),
    );
    const { href: link } = yield* Site.staffServicePage(id);
    return {
      facts: (wording) => ({
        customer: service.customer.name,
        product: calledIn(wording, service),
        domain: service.domain === null ? "" : wording.format.host(service.domain),
        link,
      }),
    };
  }),
  StaffView: Effect.fnUntraced(function* ({ count, names, viewId: id }) {
    const { read } = yield* Database;
    const { conditions, name: view } = yield* asked(read.query.savedViews.findFirst({ where: { id } }));
    const { href: link } = yield* Site.staffViewPage(conditions);
    return { facts: ({ format }) => ({ view, count: format.number(count), details: Array.join(names, "\n"), link }) };
  }),
  StaffReports: Effect.fnUntraced(function* ({ day, dispatchId, invoices }) {
    const { comeIn, parts, span } = yield* Dispatches.contentOf(dispatchId, day);
    const modules = yield* Modules.named;
    const brought = yield* PluginReports.views;
    return {
      enclosures: Array.filter(Array.map(parts, Struct.get("file")), Predicate.isNotNull),
      facts: (wording, { address }) => {
        const { format, messages } = wording;
        const { entries, invoices: _, ...lacks } = messages.mail.reports;
        const described = describing(messages.report, brought, wording.translate);
        return {
          period: span === null ? format.day(day) : format.span(span),
          reports: Array.map(parts, ({ lack, link, name, sums }) => ({
            report:
              name._tag === "Report"
                ? described(name.name).title
                : name._tag === "Export"
                  ? name.name
                  : messages.mail.reports.invoices,
            // Who reads the log may not see the figures.
            details: Redacted.make(
              valuesOf(
                Array.map(sums, ({ cells, column }) => ({
                  label:
                    column === null ? entries : name._tag === "Report" ? labelOf(described(name.name), column) : column,
                  value: format.list(Array.map(cells, (cell) => cellText(cell, wording, modules))),
                })),
                messages,
              ),
            ),
            reason: lack === null ? "" : lacks[lack],
            // Who does not work here comes to the invoices alone, with a link of their own.
            link:
              link === null
                ? ""
                : Array.contains(comeIn, address)
                  ? link.href
                  : name._tag === "Invoices" && invoices !== null
                    ? invoices
                    : "",
          })),
        };
      },
    };
  }),
  StaffSummary: Effect.fnUntraced(function* ({ runId }) {
    const { counts, run } = yield* DailyHistory.summary(runId);
    const { href: link } = yield* Site.staffDailyRunPage(runId);
    return {
      facts: ({ format, messages }) => {
        const lines = (of: (count: DailyCount) => number | null) =>
          valuesOf(
            Array.flatMap(counts, (one) => {
              const many = of(one);
              return many === null || many === 0
                ? []
                : [{ label: messages.vocabulary.dailyTask[one.task], value: format.number(many) }];
            }),
            messages,
          );
        return {
          day: format.day(run.day),
          details: lines(({ done }) => done),
          failures: run.failed === 0 ? "" : format.number(run.failed),
          heldBack: lines(({ heldBack }) => heldBack),
          link,
        };
      },
    };
  }),
  StaffDigest: Effect.fnUntraced(function* ({ adminId, toldAt }) {
    const { read } = yield* Database;
    const found = yield* read.query.digestEntries.findMany({
      where: { adminId, toldAt: { eq: toldAt } },
      orderBy: { createdAt: "asc", id: "asc" },
    });
    if (!Array.isReadonlyArrayNonEmpty(found)) return yield* new NotFound();
    return {
      facts: ({ format }) => ({
        day: format.day(format.dayOf(toldAt)),
        // It is made of what its reader may see. Who reads the log may see less.
        entries: Array.map(found, ({ createdAt, link, subject }) => ({
          at: format.instantWithZone(createdAt),
          subject: Redacted.make(subject),
          link: link ?? "",
        })),
      }),
    };
  }),
  StaffFailure: Effect.fnUntraced(function* ({ failureId: id }) {
    const { read } = yield* Database;
    const { task, subject, trouble } = yield* asked(
      read.query.failures.findFirst({
        columns: { task: true, subject: true, trouble: true },
        where: { id },
      }),
    );
    const { href: link } = yield* Site.staffFailurePage(id);
    const heard = task === "hear" ? heardIn(subject) : Option.none();
    const about = Option.isSome(heard) ? yield* Modules.nameOf(heard.value.listener) : subject;
    return {
      facts: (wording) => ({
        task: wording.messages.vocabulary.task[task],
        subject: about,
        reason: troubleText(trouble, wording.messages),
        link,
      }),
    };
  }),
  StaffEvent: Effect.fnUntraced(function* ({ deliveryId: id }) {
    const { read } = yield* Database;
    const { event, hook } = yield* asked(read.query.hookDeliveries.findFirst({ where: { id }, with: { hook: true } }));
    const modules = yield* Modules.named;
    return {
      language: hook.language,
      facts: (wording) => {
        const telling = tellingOf(event, wording, modules);
        const facts = Array.map(telling.facts, ({ name, value }) => ({ label: name, value }));
        return { event: telling.title, details: valuesOf(facts, wording.messages), link: event.link ?? "" };
      },
    };
  }),
  StaffMailReturned: Effect.fnUntraced(function* ({ logId: id }) {
    const { read } = yield* Database;
    const { customer, recipient, returned } = yield* asked(
      read.query.emailLogs.findFirst({
        columns: { recipient: true, returned: true },
        where: { id },
        with: { customer: { columns: { name: true } } },
      }),
    );
    const { href: link } = yield* Site.staffMailPage(id);
    // Its subject is for those who may read the mail, whom the link leads to it.
    return { facts: () => ({ customer: customer?.name ?? "", email: recipient, reason: returned ?? "", link }) };
  }),
  StaffCampaignHalted: Effect.fnUntraced(function* ({ campaignId: id, halt }) {
    const { read } = yield* Database;
    const { name } = yield* asked(read.query.campaigns.findFirst({ columns: { name: true }, where: { id } }));
    const { href: link } = yield* Site.staffCampaignPage(id);
    return { facts: (wording) => ({ event: name, reason: haltText(halt, wording), link }) };
  }),
  StaffKeyEnding: Effect.fnUntraced(function* ({ keyId }) {
    const told = yield* endOfKey(keyId);
    const { href: link } = yield* Site.ownKeyPage(keyId);
    return { facts: (wording) => ({ ...told(wording), link }) };
  }),
  StaffInvitation: Effect.fnUntraced(function* ({ adminId, link, until }) {
    const { read } = yield* Database;
    const { maker, role } = yield* asked(
      read.query.admins.findFirst({ where: { id: adminId }, with: { role: true, maker: { columns: { name: true } } } }),
    );
    return {
      facts: ({ format }, { address }) => ({
        actor: maker?.name ?? "",
        role: role.name,
        email: address,
        until: format.instantWithZone(until),
        link,
      }),
    };
  }),
  StaffServer: Effect.fnUntraced(function* ({ checks, isAnswering, name, serverId }) {
    const { href: link } = yield* Site.staffServersPage;
    const activity = Activity.cases[isAnswering ? "ServerAnswering" : "ServerSilent"].make({ serverId, name, checks });
    const tell = yield* telling;
    return { facts: (wording) => ({ event: tell(wording, activity), link }) };
  }),
  StaffReported: Effect.fnUntraced(function* ({ activityId: id }) {
    const { read } = yield* Database;
    const entry = read.query.activities.findFirst({
      columns: { activity: true },
      where: { id },
      with: { customer: { columns: { name: true } } },
    });
    const { address, customer, name, text } = yield* asked(
      Effect.map(entry, (found) =>
        found?.activity._tag === "EventReported" ? { ...found.activity, customer: found.customer } : undefined,
      ),
    );
    const { href } = yield* Site.staffEntryPage(id);
    return { facts: () => ({ event: name, customer: customer?.name ?? "", details: text, link: address ?? href }) };
  }),
  StaffVisitorBlocked: Effect.fnUntraced(function* ({ email, network, until }) {
    const { href: link } = yield* Site.staffBlocksPage;
    return { facts: ({ format }) => ({ network, email, until: format.instantWithZone(until), link }) };
  }),
  StaffFilesHeld: Effect.fnUntraced(function* ({ files }) {
    const { href: link } = yield* Site.staffStoresPage;
    return {
      facts: ({ format, messages }) => {
        const { TooLarge } = messages.vocabulary.fileScan;
        const reasons = Array.flatMap(files, ({ scan }) =>
          scan._tag === "TooLarge" ? [TooLarge] : Array.fromNullishOr(scan.what),
        );
        return {
          file: format.list(Array.map(files, Struct.get("name"))),
          reason: format.list(Array.dedupe(reasons)),
          link,
        };
      },
    };
  }),
  StaffEmergencySignIn: Effect.fnUntraced(function* ({ adminId: id, at, device, ip }) {
    const { read } = yield* Database;
    const { name } = yield* asked(read.query.admins.findFirst({ where: { id }, columns: { name: true } }));
    const { href: link } = yield* Site.staffAdminPage(id);
    return {
      facts: ({ format, messages }) => ({
        actor: name,
        at: format.instantWithZone(at),
        device: messages.device(device),
        origin: ip,
        link,
      }),
    };
  }),
} satisfies {
  readonly [Name in WordedName]: (message: Extract<Message, { readonly _tag: Name }>) => Uses<Name>;
};

/** What was done, in the words of whoever reads the mail, with what plugins call their modules. */
const telling = Effect.map(
  Modules.named,
  (modules) => (wording: Wording, activity: Activity) =>
    activityText({ ...wording, naming: { modules, translate: wording.translate } }, activity),
);

/** A dispute, and what every mail about one says of it. */
const aboutDispute = Effect.fnUntraced(function* (id: DisputeId) {
  const { read } = yield* Database;
  const { amount, cause, customer, dueBy, gateway, payment, reason } = yield* asked(
    read.query.disputes.findFirst({
      where: { id },
      with: {
        customer: { columns: { name: true }, with: { money: true } },
        payment: { columns: { reference: true } },
      },
    }),
  );
  const { href: link } = yield* Site.staffDisputePage(id);
  const { code, decimals } = customer.money;
  const modules = yield* Modules.namedOpenly;
  return {
    dueBy,
    reasonIn: ({ messages }: Wording) => disputeReason(messages, { cause, reason }),
    about: ({ format, translate }: Wording) => ({
      customer: customer.name,
      amount: format.money({ amount, currency: { code, decimals } }),
      payment: payment.reference,
      provider: moduleName(gateway, { modules, translate }),
      link,
    }),
  };
});

/** A project, with a link to it if the operator shows customers their projects. */
const aboutProject = Effect.fnUntraced(function* (id: ProjectId) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { dueOn, state, title } = yield* asked(read.query.projects.findFirst({ where: { id }, with: { state: true } }));
  const link = settings.projectsShown === null ? "" : (yield* Site.projectPage(id)).href;
  return {
    facts: (wording: Wording) => ({
      project: title,
      status: projectStatusName(wording, state),
      dueOn: dueOn === null ? "" : wording.format.day(dueOn),
      link,
    }),
  };
});

/** What somebody has left in their cart, as far as it is still sold. */
const aboutCart = Effect.fnUntraced(function* (id: CartId) {
  const { read } = yield* Database;
  const { contents } = yield* asked(read.query.carts.findFirst({ where: { id } }));
  const products = yield* read.query.products.findMany({
    columns: { id: true, name: true },
    where: {
      id: { in: Array.map(contents.items, ({ product }) => product.productId) },
      status: { in: [...SoldProductStatus.literals] },
    },
  });
  if (Array.isReadonlyArrayEmpty(products) && Array.isReadonlyArrayEmpty(contents.domains))
    return yield* new NotFound();
  const { href: link } = yield* Site.ownCartPage;
  return {
    facts: (wording: Wording) => ({
      holdings: listed(
        [
          ...Array.map(products, ({ name }) => wording.translate(name)),
          ...Array.map(contents.domains, ({ name }) => wording.format.host(name)),
        ],
        wording.format.list,
      ),
      link,
    }),
  };
});

/** What staff write about. They can write of what is over as well, but not of an invoice that nobody has got yet. */
const aboutMatter = {
  Customer: ({ id }) => aboutCustomer(id),
  Service: ({ id }) => aboutAccess(...ServiceStatus.literals)(id),
  Domain: ({ id }) => aboutDomain({ domainId: id }),
  Invoice: Effect.fnUntraced(function* ({ id }) {
    const { facts, invoice } = yield* aboutInvoice(...IssuedStatus.literals)({ invoiceId: id });
    const settled = yield* invoice.status === "unpaid" ? chargeOf(invoice) : paymentOf(invoice);
    const transfer = yield* transferOf(invoice.id, invoice.customerId);
    const start = yield* startOf(invoice.id);
    return {
      facts: (wording) => ({
        paidOn: "",
        chargeOn: "",
        ...facts(wording),
        ...settled(wording),
        ...transfer(wording),
        ...start(wording),
      }),
    };
  }),
  Project: ({ id }) => aboutProject(id),
  Cart: ({ id }) => aboutCart(id),
} satisfies { readonly [Name in Matter["_tag"]]: (matter: Extract<Matter, { readonly _tag: Name }>) => Uses<Name> };

/** What staff have written. Who sends it and what goes along is in the template with which they began, or with the campaign. */
const written = Effect.fnUntraced(function* ({
  about,
  campaignId,
  draft,
  files = [],
  meant,
  sender,
  substitute,
  templateId,
}: Extract<Message, { readonly _tag: "Custom" }>) {
  const { read } = yield* Database;
  const begun = yield* chosenTemplate(templateId);
  // A file that was removed meanwhile stays behind.
  const along = Array.isReadonlyArrayEmpty(files)
    ? []
    : yield* read.query.customerFiles.findMany({ where: { id: { in: [...files] } }, orderBy: { id: "asc" } });
  const ofCampaign =
    campaignId === undefined
      ? []
      : yield* read.query.campaignFiles.findMany({ where: { campaignId }, orderBy: { id: "asc" } });
  const { facts } = yield* about._tag === "Customer"
    ? aboutCustomer(about.id, meant)
    : Matter.match(about, aboutMatter);
  return {
    facts,
    template: {
      ...begun,
      delivery:
        sender === undefined
          ? (begun?.delivery ?? usualDelivery)
          : { ...usualDelivery, senderName: sender.name, senderAddress: sender.address },
      files: [...(begun?.files ?? []), ...along, ...ofCampaign],
      drafts: draft,
      ...(substitute === undefined ? {} : { substitute }),
    },
  };
});

export const subjectOf = (message: Message) => Message.match(message, { ...abouts, Custom: written });
