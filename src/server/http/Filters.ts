/**
 * What a call can be asked for in its address, and what it is about there, in words. Most say it beside the field. What means
 * the same wherever it stands, such as `before`, says it here once.
 */
import { Array, pipe, Record, String } from "effect";

import type { Words } from "./Remarks.ts";

/** By its name, or by the call and its name where it means something else there. */
const usual: Words = {
  accountId: "Only money that came to this bank account.",
  address: "The address that it is about.",
  adminId: "Only what this administrator did.",
  affiliates: "The IDs of the affiliates that it is about.",
  assignee: "Whose work it is: `mine`, that of `nobody`, or that of the administrator with this ID.",
  before: "What `next` says in the part of the list before. Without it, the list begins at its first entry.",
  categoryId: "Only what is in this category.",
  changedSince:
    "Only what is new since this moment, or to which something has happened that the log tells of, such as a payment for an invoice. Of customers it is everything in their account.",
  country: "Only customers in this country, by its code in ISO 3166.",
  currency: "Only what is in this currency, by its code in ISO 4217.",
  customerId: "Only what this customer has.",
  customers: "The IDs of the customers that are meant, instead of all that match.",
  cycle: "Only what is paid for in this cycle.",
  day: "The day that it is about.",
  department: "Only tickets of this department.",
  departmentId: "Only tickets of this department.",
  domains: "The IDs of the domains that are meant, instead of all that match.",
  due: "Only what is due by then: what is late already, what is due today, or within a week.",
  event: "Only this event.",
  extension: "Only domains with this extension, such as `.com`.",
  from: "The first day that counts.",
  group: "Only customers of this group.",
  groupId: "Only customers of this group.",
  importId: "The import that it is about.",
  invoice: "Only the part of this invoice.",
  invoiceId: "Only what is about this invoice.",
  invoices: "The IDs of the invoices that are meant.",
  issue: "Only this disturbance.",
  key: "The secret at the end of the link with which somebody reads a ticket who has no account.",
  kind: "Only what is of this kind.",
  labelId: "Only orders with this label.",
  language: "The language of what is written for people in the answer.",
  limit: "How many entries are wanted at most, 50 if nobody says so.",
  month: "Only those of this month, such as `2026-12`.",
  nameservers: "The name servers that are asked.",
  network: "The network that it is about, such as `203.0.113.0/24`, or a single address.",
  on: "The day on which it would end.",
  order: "By what the list is put in order. A `-` before it turns the order round.",
  orderId: "Only what came of this order.",
  orders: "The IDs of the orders that are meant, instead of all that match.",
  part: "Only what is in this part of the list.",
  payment: "Only orders whose first payment stands like this.",
  placedUntil: "The last day on which they were placed.",
  product: "Only services with this product.",
  productId: "Only services with this product.",
  products: "The IDs of the products that it is about.",
  projectId: "Only tasks of this project.",
  readers: "Only what these people can read.",
  record: "The ID of the record here.",
  registrar: "Only what is at this registrar, by the name that its plugin has.",
  search: "Words that have to be in it.",
  server: "Only services on this server.",
  serverId: "Only what is on this server.",
  serviceId: "Only what is about this service.",
  services: "The IDs of the services that are meant.",
  since: "The moment from which on the picture is there.",
  stage: "Only what is at this stage.",
  standing: "Only affiliates of whom this is true.",
  state: "Only what is in this state.",
  status: "Only what has this status.",
  successor: "What takes the place of the one that goes, for all that had it.",
  tag: "Only tickets with this tag.",
  task: "Only this kind of work.",
  ticketId: "Only what came of this ticket.",
  token: "What the link has at its end.",
  topic: "What the mail is about.",
  type: "Only pictures of this type.",
  until: "The last day that counts.",
  users: "The IDs of the people that are meant, instead of all that match.",
  year: "Only what is of this year.",
  "account.taxes.country": "The country in which the account would be, by its code in ISO 3166, instead of its own.",
  "account.taxes.taxId": "The tax ID that the account would have, instead of its own.",
  "customers.file.owing": "Those who have something to pay, or only those who should have paid by now.",
  "consents.question.request": "What the address of the page has, to which the application has led.",
  "arrivals.view.request": "What the address of the page has, to which the application has led.",
  "partings.view.request": "What the address of the page has, to which the application has led.",
  "customerData.document.parts": "The parts that are wanted, with commas between them.",
  "customerData.file.parts": "The parts that are wanted, with commas between them.",
  "domains.renewals.domains": "Only these domains, by their IDs.",
  "look.texts.area": "Only texts of this part of the pages for customers.",
  "look.texts.view": "Only texts with words of your own, or those with something to look at in one of the languages.",
  "mailTemplates.find.text": "The words that are looked for.",
  "mailTemplates.known.purpose": "What the mail is for.",
  "mailTemplates.known.specimen":
    "A mail that was sent, with whose facts the names are filled in. Without it they are made up.",
  "mailTemplates.specimens.purpose": "What the mails were for.",
  "ownMails.list.recipient": "Only mails to this address.",
  "overview.trend.step": "What one figure is about: a day, a month or a year.",
  "planning.calendar.from": "The first day that is wanted.",
  "selling.quoteOrder.gateway":
    "How the customer wants to pay, by the name that its plugin has. The day on which it is due follows from that.",
  "planning.calendar.to": "The last day that is wanted.",
  "planning.queueFile.entries": "Only these of the entries, of the one kind that is asked for.",
  "planning.views.list": "The list whose views are wanted.",
  "priceChanges.items.mail": "Only those the mail about whose price stands like this.",
  "selling.choosable.cycle": "The cycle in which the product is ordered.",
  "staffBilling.invoices.customerId": "Only invoices of this customer.",
  "staffBilling.payoutRequests.source": "Only what is paid out of this: commission, or credit.",
  "staffBilling.billables.invoicing":
    "Only work that goes on an invoice in this way: the next one, one on a day, or one again and again.",
  "staffBilling.billableSums.invoicing":
    "Only work that goes on an invoice in this way: the next one, one on a day, or one again and again.",
  "staffBilling.billableFile.invoicing":
    "Only work that goes on an invoice in this way: the next one, one on a day, or one again and again.",
  "content.download.version": "The ID of the version that is wanted.",
  "staffContent.downloadFile.version": "The ID of the version that is wanted.",
  "staffContent.downloads.access": "Only files for these people.",
  "staffContent.removeCategory.into":
    "The category that gets what is in this one. Without it, only an empty one can be deleted.",
  "staffSignIn.access.needs": "The permission that is missing, or several of which one is enough.",
  "serverMoves.view.to": "The server that is asked whether it has the accounts by now.",
  "store.directions.name": "The domain that it is about.",
  years: "For how many years the prices are.",
  discount: "Another discount for the group, in thousandths of a percent: 19000 is 19 %.",
};

/**
 * The words for all that a call can be asked for: those beside each, or else what it means wherever it stands, or those of its
 * type. Each comes with the name of its type, if that has one.
 */
export const wordsOfQuery = (
  call: string,
  filters: ReadonlyArray<readonly [name: string, type: string | undefined]>,
  beside: Words,
  ofType: (type: string) => string | undefined,
): Words =>
  Record.fromEntries(
    Array.map(filters, ([name, type]) => [
      name,
      beside[name] ?? usual[`${call}.${name}`] ?? usual[name] ?? (type === undefined ? undefined : ofType(type)) ?? "",
    ]),
  );

/** What a part of an address is, by its group or its call and its name, by its name, or by its type. */
const parts: Words = {
  action: "What the machine is to do.",
  "services.backup": "The `id` of a backup, as the list of them has it.",
  bookkeeper: "The program for accounting, by the name that its plugin has.",
  code: "The code of the affiliate, as their link has it.",
  deed: "What is to be done, by the name that the panel of the service has for it.",
  domain: "The name of the domain.",
  event: "The name of the event.",
  extension: "The extension, such as `.com`.",
  from: "The first day of the period.",
  gateway: "The payment provider, by the name that its plugin has.",
  key: "The key, as the list of them has it.",
  kind: "Of which kind it is.",
  label: "What stands before the domain in the name of the name server, such as `ns1`.",
  language: "The language of the text.",
  mailbox: "The address of the mailbox.",
  name: "The name of the domain.",
  "connections.name": "The module, by the name that its plugin has.",
  "setup.name": "The plugin, or what one has brought, by its name.",
  number: "The number of the version.",
  page: "The page or the section, by the name of its plugin and its own, such as `our-bank:charges`.",
  "pluginPages.deed": "What is to be done, by the name that the plugin has for it.",
  "ownPluginPages.deed": "What is to be done, by the name that the plugin has for it.",
  "customers.findTaxId.number": "The tax ID, with the letters of its country.",
  part: "Which part of the product it is.",
  program: "The program that the file is for, by the name that its plugin has.",
  realm: "The side on which somebody signs in.",
  registrar: "The registrar, by the name that its plugin has.",
  service: "The service for the second step, by the name that its plugin has.",
  setting: "The name of the setting.",
  slug: "The end of the address of its page.",
  "elsewhere.slug": "The service at which somebody signs in, by its `slug`.",
  "self.slug": "The service at which somebody signs in, by its `slug`.",
  "staffSignIn.slug": "The service at which somebody signs in, by its `slug`.",
  token: "What the link has at its end.",
  BillableId: "The ID of the work that is to be billed.",
  EmailLogId: "The ID of the mail.",
  LetInId: "The ID of the request.",
  PayableId: "The ID of the invoice, or of the payment of several.",
};

/** What a type is called where people read of it, such as "API key" for `ApiKeyId`. */
const nounOf = (type: string): string =>
  pipe(
    String.replace(/Id$/u, "")(type),
    String.split(/(?=[A-Z])/u),
    Array.map(String.toLowerCase),
    Array.join(" "),
    String.replace(/\bapi\b/u, "API"),
  );

/** The words for a part of an address: those for this call, or else of its type, or what it means wherever it stands. */
export const wordsOfPart = (
  { group, name: call }: { readonly group: string; readonly name: string },
  name: string,
  type: string | undefined,
  ofType: (type: string) => string | undefined,
): string =>
  parts[`${group}.${call}.${name}`] ??
  parts[`${group}.${name}`] ??
  (type === undefined
    ? undefined
    : (parts[type] ?? (String.endsWith("Id")(type) ? `The ID of the ${nounOf(type)}.` : ofType(type)))) ??
  parts[name] ??
  "";
