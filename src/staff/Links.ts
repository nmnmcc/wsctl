/** The names of things. They lead to their pages whoever may open those. */
import type { Html } from "effect/ui/html";

import { Breaking, Stated, Tag } from "#components/Show";
import { InvoiceBadge } from "#components/Status";
import type { Wording } from "#components/Words";
import type { ConnectionKind } from "#domain/Connections";
import type { DomainId } from "#domain/Ids";
import { Matter } from "#domain/Matter";
import type { AccountKind, ModuleKind } from "#domain/Modules";
import type {
  CustomerName,
  GroupName,
  InvoiceName,
  OrderName,
  QuoteName,
  ServiceName,
  UserName,
} from "#domain/Reference";
import { accountOf, type Hit, holderOf } from "#domain/Search";
import type { StaffServiceView } from "#domain/Services";
import type { TicketName } from "#domain/Support";
import type { HostName } from "#domain/Text";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { counted } from "#localization/Counted";

import { StaffRoute } from "./routes.ts";

/** What `Visit` says of the reader. */
export interface Reader {
  readonly sees: (tag: StaffRoute["_tag"]) => boolean;
}

/** The page of a record, and what it is called among the pages. */
export const pageOf = Matter.match({
  Order: ({ id }) => ({ tag: "Order", href: StaffRoute.Order.href({ params: { id } }) }) as const,
  Quote: ({ id }) => ({ tag: "Quote", href: StaffRoute.Quote.href({ params: { id } }) }) as const,
  Ticket: ({ id }) => ({ tag: "Ticket", href: StaffRoute.Ticket.href({ params: { id } }) }) as const,
  Project: ({ id }) => ({ tag: "Project", href: StaffRoute.Project.href({ params: { id } }) }) as const,
  Payment: ({ id }) => ({ tag: "Transactions", href: StaffRoute.Transaction.href({ params: { id } }) }) as const,
  Billable: ({ id }) => ({ tag: "Billable", href: StaffRoute.Billable.href({ params: { id } }) }) as const,
  Expense: ({ id }) => ({ tag: "Expense", href: StaffRoute.Expense.href({ params: { id } }) }) as const,
  Server: ({ id }) => ({ tag: "Server", href: StaffRoute.Server.href({ params: { id } }) }) as const,
  Service: ({ id }) => ({ tag: "Service", href: StaffRoute.Service.href({ params: { id } }) }) as const,
  Domain: ({ id }) => ({ tag: "Domain", href: StaffRoute.Domain.href({ params: { id } }) }) as const,
  Invoice: ({ id }) => ({ tag: "Invoice", href: StaffRoute.Invoice.href({ params: { id } }) }) as const,
  Customer: ({ id }) => ({ tag: "Customer", href: StaffRoute.Customer.href({ params: { id } }) }) as const,
  MailAccount: ({ id }) => ({ tag: "MailAccount", href: StaffRoute.MailAccount.href({ params: { id } }) }) as const,
});

const link = <M>(h: Html.H<M>, isOpen: boolean, href: string, name: string) =>
  isOpen ? h.a.attr("href", href).children(Stated(h, name)) : Stated(h, name);

/** The name of a group of customers. */
export const GroupTag = <M>(h: Html.H<M>, { name }: typeof GroupName.Type) => Tag(h, null, name);

/** A customer. Only an erased account has no name, and there is nothing to see of it. */
export const CustomerLink = <M>(
  h: Html.H<M>,
  words: Wording,
  { sees }: Reader,
  { id, name }: typeof CustomerName.Type,
) =>
  name === ""
    ? h.span.class("faint").children(words.messages.common.erased)
    : link(h, sees("Customer"), StaffRoute.Customer.href({ params: { id } }), name);

/** Whose a record is that was found, or whom it is about: an account, or somebody who has none. */
export const HolderLink = <M>(h: Html.H<M>, words: Wording, reader: Reader, hit: Hit) => {
  const customer = accountOf(hit);
  return customer === null ? holderOf(hit) : CustomerLink(h, words, reader, customer);
};

/** Someone who signs in on the side of customers. */
export const UserLink = <M>(h: Html.H<M>, { sees }: Reader, { id, name }: typeof UserName.Type) =>
  link(h, sees("User"), StaffRoute.User.href({ params: { id } }), name);

/** The server of something, as staff call it. */
export const ServerLink = <M>(
  h: Html.H<M>,
  { sees }: Reader,
  { serverId, serverName }: Pick<StaffServiceView, "serverId" | "serverName">,
) =>
  serverId === null || serverName === null
    ? null
    : link(h, sees("Server"), StaffRoute.Server.href({ params: { id: serverId } }), serverName);

export const OrderLink = <M>(h: Html.H<M>, { sees }: Reader, { id, number }: typeof OrderName.Type) =>
  link(h, sees("Order"), StaffRoute.Order.href({ params: { id } }), number);

export const QuoteLink = <M>(h: Html.H<M>, { sees }: Reader, { id, number }: typeof QuoteName.Type) =>
  link(h, sees("Quote"), StaffRoute.Quote.href({ params: { id } }), number);

/** A ticket by its subject. */
export const TicketLink = <M>(h: Html.H<M>, { sees }: Reader, { id, subject }: typeof TicketName.Type) =>
  link(h, sees("Ticket"), StaffRoute.Ticket.href({ params: { id } }), subject);

/** An invoice by its number. */
export const InvoiceNumber = <M>(
  h: Html.H<M>,
  words: Wording,
  { sees }: Reader,
  { id, number }: Pick<typeof InvoiceName.Type, "id" | "number">,
) => link(h, sees("Invoice"), StaffRoute.Invoice.href({ params: { id } }), number ?? words.messages.document.invoice);

/** The same with its state, where nothing else tells it. */
export const InvoiceLink = <M>(h: Html.H<M>, words: Wording, reader: Reader, invoice: typeof InvoiceName.Type) =>
  h.span.class("row").children(InvoiceNumber(h, words, reader, invoice), InvoiceBadge(h, words, invoice));

/** A service by its product and how many there are of it, with its domain below. */
export const ServiceLink = <M>(
  h: Html.H<M>,
  words: Wording,
  { sees }: Reader,
  { domain, id, product, quantity = 1 }: typeof ServiceName.Type & { readonly quantity?: number },
) =>
  h.div(
    link(
      h,
      sees("Service"),
      StaffRoute.Service.href({ params: { id } }),
      counted(words, words.translate(product), quantity),
    ),
    domain !== null && h.div.class("faint small").children(Breaking(h, words.format.host(domain))),
  );

/** The same as a text. */
export const serviceTitle = (
  { format, translate }: Wording,
  { sales }: StaffTexts,
  { domain, product }: Pick<typeof ServiceName.Type, "domain" | "product">,
) => (domain === null ? translate(product) : sales.named(translate(product), format.host(domain)));

export const DomainLink = <M>(
  h: Html.H<M>,
  { format }: Wording,
  { sees }: Reader,
  { id, name }: { readonly id: DomainId; readonly name: HostName },
) => link(h, sees("Domain"), StaffRoute.Domain.href({ params: { id } }), format.host(name));

/** A page on which wsctl learns how to reach another system. */
export interface ModulePlace {
  readonly tag: "Connection" | "Files" | "Imports" | "Servers" | "Settings" | "TaxRules";
  readonly href: string;
}

/** The connections of one kind. */
export const connectionsOf = (kind: ConnectionKind): string => StaffRoute.Connections.href({ search: { kind } });

const accountPlace =
  (kind: AccountKind) =>
  (name: string): ModulePlace => ({ tag: "Connection", href: StaffRoute.Connection.href({ params: { kind, name } }) });

/** Where a module of each kind is set up. A panel has servers, a service for files has stores, a theme is worn, a language is offered, and a reader of another system is told where that is when it reads. */
export const modulePlace: { readonly [Kind in ModuleKind]: (name: string) => ModulePlace } = {
  gateway: accountPlace("gateway"),
  authority: accountPlace("authority"),
  registrar: accountPlace("registrar"),
  accessPoint: accountPlace("accessPoint"),
  bookkeeper: accountPlace("bookkeeper"),
  rateSource: accountPlace("rateSource"),
  relay: accountPlace("relay"),
  assessor: accountPlace("assessor"),
  captcha: accountPlace("captcha"),
  secondStep: accountPlace("secondStep"),
  connector: accountPlace("connector"),
  decider: accountPlace("decider"),
  taxService: accountPlace("taxService"),
  invoiceSystem: accountPlace("invoiceSystem"),
  mailingList: accountPlace("mailingList"),
  exporter: accountPlace("exporter"),
  certificateSupplier: accountPlace("certificateSupplier"),
  panel: () => ({ tag: "Servers", href: StaffRoute.Servers.href() }),
  fileStore: () => ({ tag: "Files", href: StaffRoute.Files.href() }),
  theme: () => ({ tag: "Settings", href: StaffRoute.Settings.href({ params: { section: "look" } }) }),
  language: () => ({ tag: "Settings", href: StaffRoute.Settings.href({ params: { section: "company" } }) }),
  importer: () => ({ tag: "Imports", href: StaffRoute.Imports.href() }),
};
