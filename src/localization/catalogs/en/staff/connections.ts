import { type Count, pluralOf } from "../../../Plural.ts";

const plural = pluralOf("en");

/** All connections with other systems in one list, and what can be connected. */
export const connections = {
  type: "Type",
  service: "Service",
  kinds: {
    gateway: "Payment providers",
    registrar: "Registrars",
    mail: "Email accounts",
    hook: "Chat and webhooks",
    signIn: "Sign-in services",
    accessPoint: "Access points",
    bookkeeper: "Accounting",
    authority: "Tax authorities",
    rateSource: "Exchange rates",
    assessor: "Fraud checks",
    captcha: "Captchas",
    secondStep: "Second steps",
    connector: "Other systems",
    decider: "Rules",
    taxService: "Tax services",
    invoiceSystem: "National invoice systems",
    mailingList: "Newsletters",
    exporter: "Accounting files",
    certificateSupplier: "Certificates",
  },
  /** What is left at a registrar, and what is to be paid from it soon. */
  funds: {
    balance: "Balance",
    renewals: "Renewals in 30 days",
    unknown: "Renewals without a known cost",
    expiresOn: "Expiry",
    autoRenew: "Auto-renewal",
    cost: "Cost",
    yearly: "Cost per year",
  },
  /** What is paid through a payment provider, and another one in its place. */
  use: {
    title: "Payments through this provider",
    invoices: "Unpaid invoices",
    customers: "Preferred by customers",
    keeping: "Customers with a saved payment method",
    replace: "Replace provider",
    by: "Replacement",
    any: "Left to each customer",
    asks: (count: Count) =>
      plural(count, {
        one: `Ask ${count.text} customer without another saved payment method for a new one`,
        other: `Ask ${count.text} customers without another saved payment method for a new one`,
      }),
    effect:
      "The provider is turned off; payments under way still arrive, and refunds of earlier payments remain possible",
  },
  /** What an access point has delivered. */
  carried: {
    delivered: "Delivered this month",
    failed: "Failed this month",
    documents: "Documents",
    document: "Document",
    givenAt: "Handed over",
    took: "Time taken",
    state: "Status",
  },
  /** What a program for accounting has got. */
  submitted: {
    /** A line below a document of which a payment was told. */
    payment: (amount: string): string => `Payment: ${amount}`,
    entered: "Entered this month",
    waiting: "Waiting",
    failed: "Failed",
    earlier: "Send earlier documents",
    since: "Issued since",
    send: "Send documents",
    ordered: (count: Count) =>
      plural(count, { one: `Sending ${count.text} document`, other: `Sending ${count.text} documents` }),
    nothing: "No documents missing",
    open: "Open in the program",
  },
  /** Whom a program for newsletters knows. */
  subscribers: {
    comparedAt: "Last compared",
    subscribed: "Subscribed",
    left: "Unsubscribed",
    refused: "Rejected",
    refusals: "Rejected addresses",
    reason: "Reason",
    compare: "Compare now",
  },
  states: {
    good: "Working",
    unused: "Not used yet",
    on: "On",
    failing: "Failing",
    ending: "Expires soon",
    waits: "Waiting for consent",
    off: "Off",
  },
  problems: "Problems",
  /** Those that are off. */
  allOff: "Off",
  find: "Name or service",
  lastDays: (count: Count) => plural(count, { one: `Last ${count.text} day`, other: `Last ${count.text} days` }),
  /** What is read out for the bars of the last days. */
  days: {
    good: (count: Count) =>
      plural(count, { one: `${count.text} day without failures`, other: `${count.text} days without failures` }),
    failed: (count: Count) =>
      plural(count, { one: `${count.text} day with failures`, other: `${count.text} days with failures` }),
    unused: (count: Count) => plural(count, { one: `${count.text} day unused`, other: `${count.text} days unused` }),
  },
  succeededAt: "Last success",
  test: "Test",
  testAll: "Test all",
  works: (name: string) => `${name} works`,
  fails: (name: string) => `${name} does not work`,
  sent: "Test sent",
  untried: (name: string) => `No test available for ${name}`,
  tested: (count: Count) =>
    plural(count, { one: `${count.text} connection tested`, other: `${count.text} connections tested` }),
  none: "No connections",
  required: "Required",
  mailAccess: "Password, API key or consent",
  address: "Address",
  existing: "Connected",
  add: "Set up",
  uses: { sends: "Sends emails", reads: "Reads emails" },
  callsToday: "Calls today",
  unanswered: "Unanswered today",
  averageTime: "Average time",
  mode: "Mode",
  modes: { live: "Live", test: "Test" },
  lastTest: "Last test",
  /** What a test has asked. */
  steps: {
    access: "Access",
    send: "Sending",
    receive: "Receiving",
    mail: "Test email",
    mailbox: "Mailbox",
    account: "Account",
    balance: "Balance",
  },
  passed: "Passed",
  untested: "No test yet",
  configuration: "Configuration",
  merchant: "Account",
  noticesTo: "Address for notifications",
  /** The secrets that are stored, such as keys. */
  secrets: "Credentials",
  changedAt: "Entered",
  changedBy: "Entered by",
  endsOn: "Valid until",
  validUntil: (day: string) => `Credentials valid until ${day}`,
  replace: "Replace",
  replacing: (secret: string) => `Replace ${secret}`,
  newSecret: "New value",
  /** A secret that wsctl has made, and that another program has as well. */
  shared: {
    signing: "Signing secret",
    client: "Client secret",
    createdBy: "Created by",
    replacing: "Replace secret",
    former: "Previous secret",
    end: "End now",
    ending: "End previous secret",
    onlyOnce: "Shown only once",
    kept: "Done",
  },
  application: "Application",
  /** For how long notifications count that were signed with the former secret. */
  former: { label: "Previous value", now: "Invalid immediately", hour: "Valid for 1 hour", day: "Valid for 1 day" },
  formerUntil: (moment: string) => `Previous value valid until ${moment}`,
  calls: "Calls",
  noCalls: "No calls",
};
