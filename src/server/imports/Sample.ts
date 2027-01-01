/** Files as an import wants them, with a line or two for each kind of record, to go on from. */
import { Array, Effect, Record } from "effect";

import { columnsOf, type ImportFile, type ImportPlan } from "#domain/Imports";

import * as Csv from "../Csv.ts";
import type { Lines } from "./Reading.ts";

/** What the files name that come along. */
export const enclosures = { "slow-page.txt": "https://navy.example/shop answers after ten seconds.\n" };

/** What the sample calls one of its columns, to show how the plan says that. */
const vatNumber = "VAT number";

/** The plan that goes with them. It says of what stands in the files what it means here. */
export const plan: typeof ImportPlan.Encoded = {
  source: "old-system",
  days: "ymd",
  decimal: ".",
  columns: { customers: { taxId: vatNumber } },
  values: { tickets: { status: { "Waiting for the customer": "answered" } } },
};

const lines: Readonly<Record<ImportFile, Lines>> = {
  currencies: [
    { code: "EUR", rate: "1" },
    { code: "USD", rate: "1.10" },
  ],
  groups: [{ name: "Resellers", discount: "10", taxExempt: "no" }],
  departments: [{ name: "Billing", offered: "yes" }],
  statuses: [{ name: "On hold", meaning: "held" }],
  taxes: [{ id: "1", name: "VAT", taxRate: "20", country: "GB" }],
  products: [
    {
      id: "1",
      productGroup: "Web hosting",
      name: "Basic 5 GB",
      description: "One website with 5 GB of space.",
      kind: "hosting",
      status: "draft",
      needsDomain: "yes",
      taxed: "yes",
    },
    { id: "2", parents: "1", name: "Another address", description: "An IP address of its own.", taxed: "yes" },
  ],
  options: [
    { id: "1", products: "1", optionGroup: "Basic", name: "Backups", kind: "select" },
    { id: "2", products: "1", optionGroup: "Basic", name: "Mailboxes", kind: "quantity", maximum: "50" },
  ],
  values: [
    { option: "1", id: "1", name: "Weekly" },
    { option: "1", id: "2", name: "Daily" },
  ],
  prices: [
    { product: "1", currency: "EUR", cycle: "monthly", price: "10.00", setupFee: "5.00" },
    { product: "1", currency: "EUR", cycle: "annually", price: "100.00", setupFee: "0.00" },
    { product: "2", currency: "EUR", cycle: "monthly", price: "2.00" },
    { option: "1", value: "Daily", currency: "EUR", cycle: "monthly", price: "1.00" },
    { option: "2", currency: "EUR", cycle: "monthly", price: "0.50" },
  ],
  fields: [
    { id: "1", name: "Trade", kind: "choice", choices: "Agency, Shop, Other", internal: "no", atOrder: "yes" },
    { id: "2", product: "1", name: "PHP version", kind: "line" },
  ],
  extensions: [{ name: ".com", authCode: "yes", graceDays: "30", redemptionDays: "30" }],
  terms: [
    { extension: ".com", currency: "EUR", term: "1", register: "12.00", transfer: "12.00", renew: "12.00" },
    { extension: ".com", currency: "EUR", term: "2", register: "24.00", renew: "24.00" },
  ],
  fees: [{ extension: ".com", currency: "EUR", idProtection: "3.00", redemption: "80.00" }],
  promotions: [
    {
      code: "WELCOME",
      kind: "percent",
      value: "20",
      recurring: "no",
      products: "1",
      endsOn: "2027-12-31",
      newCustomersOnly: "yes",
      running: "no",
    },
  ],
  replies: [
    {
      name: "Slow website",
      category: "Hosting",
      message: "Hello {{name}},\n\nplease send us the address of a slow page.",
    },
  ],
  announcements: [
    {
      id: "1",
      title: "New servers",
      body: "All websites are on **new servers** now.",
      publishedAt: "2024-05-02 09:00",
    },
  ],
  categories: [
    { id: "1", name: "Mail", readers: "everyone" },
    { id: "2", within: "1", name: "On a telephone", readers: "everyone" },
  ],
  articles: [
    {
      id: "1",
      category: "2",
      title: "How to add a mailbox",
      slug: "add-a-mailbox",
      body: "Open the **settings** of your telephone and choose *Mail*.",
      readers: "everyone",
      publishedAt: "2024-03-01 10:00",
      views: "120",
      useful: "14",
      useless: "2",
    },
  ],
  downloads: [
    {
      id: "1",
      category: "1",
      title: "Mail program",
      description: "For computers with Windows.",
      url: "https://downloads.example.com/mail-setup.exe",
      version: "2.1",
      publishedOn: "2024-04-01",
      readers: "customers",
    },
  ],
  customers: [
    {
      id: "1",
      email: "kim@example.com",
      name: "Kim Lee",
      company: "Lee Consulting",
      address1: "Invalidenstraße 116",
      city: "Berlin",
      postcode: "10115",
      country: "DE",
      phone: "+49 30 123456",
      registeredOn: "2021-04-01",
      verified: "yes",
      credit: "5.00",
    },
  ],
  contacts: [
    { id: "1", customer: "1", email: "books@example.com", name: "Accounting", language: "de", copies: "invoice" },
  ],
  methods: [{ id: "1", customer: "1", gateway: "stripe", token: "cus_example pm_example" }],
  mandates: [
    {
      id: "1",
      customer: "1",
      gateway: "sepadebit",
      reference: "MANDATE-1",
      holder: "Kim Lee",
      number: "DE89 3704 0044 0532 0130 00",
      signedOn: "2024-04-01",
      lastUsedOn: "2026-12-01",
    },
  ],
  affiliates: [
    { id: "1", customer: "1", code: "leeweb", joinedOn: "2022-01-10", commissionRate: "10", earned: "12.50" },
  ],
  services: [
    {
      id: "10",
      customer: "1",
      product: "1",
      status: "active",
      domain: "example.com",
      username: "example",
      cycle: "monthly",
      recurringAmount: "10.00",
      registeredOn: "2021-04-01",
      paidUntil: "2027-01-01",
    },
    {
      id: "11",
      customer: "1",
      parent: "10",
      product: "2",
      status: "active",
      cycle: "monthly",
      recurringAmount: "2.00",
      registeredOn: "2022-01-01",
      paidUntil: "2027-01-01",
    },
  ],
  choices: [
    { service: "10", option: "1", value: "Daily" },
    { service: "10", option: "2", value: "5" },
  ],
  domains: [
    {
      id: "20",
      customer: "1",
      name: "example.com",
      status: "active",
      years: "1",
      recurringAmount: "12.00",
      registeredOn: "2021-04-01",
      expiresOn: "2027-04-01",
      nameservers: "ns1.example.net ns2.example.net",
      extras: "idProtection",
    },
  ],
  invoices: [
    {
      id: "30",
      customer: "1",
      number: "2026-0815",
      status: "paid",
      issuedOn: "2026-11-24",
      dueOn: "2026-12-01",
      paidOn: "2026-11-30",
      total: "11.90",
      tax1Name: "VAT",
      tax1Rate: "19",
      tax1: "1.90",
    },
    {
      id: "31",
      customer: "1",
      number: "2026-0911",
      status: "unpaid",
      issuedOn: "2026-12-18",
      dueOn: "2027-01-01",
      total: "14.28",
      tax1Name: "VAT",
      tax1Rate: "19",
      tax1: "2.28",
    },
  ],
  lines: [
    { invoice: "30", description: "Web hosting for December", amount: "10.00", taxed: "yes" },
    { invoice: "31", description: "Web hosting for January", amount: "10.00", taxed: "yes", service: "10" },
    { invoice: "31", description: "Another address for January", amount: "2.00", taxed: "yes", service: "11" },
  ],
  payments: [
    {
      id: "40",
      customer: "1",
      invoice: "30",
      gateway: "stripe",
      reference: "pi_example",
      paidOn: "2026-11-30",
      amount: "11.90",
      fee: "0.43",
    },
  ],
  quotes: [
    {
      id: "1",
      customer: "1",
      number: "Q-17",
      subject: "A new website",
      stage: "delivered",
      sentOn: "2026-11-20",
      validUntil: "2027-06-30",
      introduction: "As we have discussed on the telephone:",
    },
  ],
  items: [{ quote: "1", description: "Design", quantity: "2", price: "400.00", discount: "5", taxed: "yes" }],
  tickets: [
    {
      id: "50",
      customer: "1",
      number: "384512",
      department: "Support",
      subject: "The website is slow",
      status: "Waiting for the customer",
      service: "10",
    },
  ],
  messages: [
    {
      id: "501",
      ticket: "50",
      author: "customer",
      writtenAt: "2026-12-01 09:00",
      message: "Every page takes ten seconds.",
    },
    {
      id: "502",
      ticket: "50",
      author: "staff",
      writtenAt: "2026-12-01 10:30",
      message: "We have moved it to a faster server.",
    },
  ],
  attachments: [{ id: "1", reply: "501", file: "slow-page.txt", name: "The slow page.txt" }],
  answers: [
    { field: "1", customer: "1", value: "Agency" },
    { field: "2", service: "10", value: "8.4" },
  ],
};

const filesOf = (all: typeof lines) =>
  Effect.all(
    Record.map(all, (rows, file) => {
      const columns = columnsOf(file);
      return Csv.plain([
        Array.map(columns, (column) => (file === "customers" && column === "taxId" ? vatNumber : column)),
        ...Array.map(rows, (row) => Array.map(columns, (column) => row[column] ?? "")),
      ]);
    }),
  );

/** The files, with all columns that they can have. */
export const files = filesOf(lines);

/**
 * All of them together, as they can be taken over at once. What a payment provider has kept nobody can take over before
 * that provider is set up, so these have their columns alone.
 */
export const together = filesOf({ ...lines, methods: [], mandates: [] });
