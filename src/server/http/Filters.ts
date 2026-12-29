/**
 * What a call can be asked for in its address, in words. Most say it beside the field. What means the same wherever it stands,
 * such as `before`, says it here once.
 */
import { Array, Record } from "effect";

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
  productId: "Only services with this product.",
  projectId: "Only tasks of this project.",
  readers: "Only what these people can read.",
  record: "The ID of the record here.",
  registrar: "Only what is at this registrar, by the name that its plugin has.",
  search: "Words that have to be in it.",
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
  year: "Only what is of this year.",
  "account.taxes.country": "The country in which the account would be, by its code in ISO 3166, instead of its own.",
  "account.taxes.taxId": "The tax ID that the account would have, instead of its own.",
  "customers.file.owing": "Those who have something to pay, or only those who should have paid by now.",
  "consents.question.request": "What the address of the page has, to which the application has led.",
  "partings.view.request": "What the address of the page has, to which the application has led.",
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
  "store.directions.name": "The domain that it is about.",
  "catalog.extensions.years": "For how many years the prices are.",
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
