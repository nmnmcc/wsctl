import { type Count, pluralOf } from "../../../Plural.ts";

const plural = pluralOf("en");

/** The accounts of a server beside the services here. */
export const comparison = {
  open: "Account check",
  again: "Check again",
  checked: "Accounts checked",
  at: "Last check",
  accounts: "Accounts",
  agreeing: "Identical",
  different: "Different",
  onlyThere: "Only on the server",
  onlyHere: "Only in wsctl",
  resold: (count: Count) =>
    plural(count, {
      one: `${count.text} account of a reseller, not listed`,
      other: `${count.text} accounts of resellers, not listed`,
    }),
  views: "Accounts and services",
  differences: "Differences",
  all: "All",
  empty: "No differences",
  noneAgrees: "No identical accounts",
  account: "Account",
  username: "Username",
  customer: "Customer",
  state: "Status",
  field: "Field",
  treatment: "Action",
  none: "none",
  noProduct: "No product with this plan",
  unlinked: "not linked",
  kinds: {
    Link: "Link",
    Domain: "Domain",
    Username: "Username",
    Address: "IP address",
    Plan: "Plan",
    Status: "Status",
    Since: "Since",
  },
  /** What becomes of a difference. */
  settle: { Here: "Update wsctl", There: "Update server", End: "End service" },
  apply: (count: Count) => plural(count, { one: `Apply ${count.text} change`, other: `Apply ${count.text} changes` }),
  applied: (count: Count) =>
    plural(count, { one: `${count.text} change applied`, other: `${count.text} changes applied` }),
  ordered: (count: Count) =>
    plural(count, {
      one: `${count.text} change requested at the server`,
      other: `${count.text} changes requested at the server`,
    }),
  effects: {
    plan: (plan: string, name: string) => `Plan “${plan}”, ${name}`,
    suspend: (name: string) => `Suspend ${name}`,
    resume: (name: string) => `Resume ${name}`,
    end: (service: string) => `End ${service}`,
    monthly: (amount: string) => `${amount} / month`,
  },
  /** Makes a service of an account that only the server has. */
  take: {
    title: (name: string) => `Import ${name}`,
    submit: "Import",
    newCustomer: "New customer",
    another: "Another customer",
    same: (plan: string) => `Other accounts with the plan “${plan}”`,
    sameNone: "Other accounts without a plan",
    all: (count: Count) => plural(count, { one: "The account", other: `All ${count.text} accounts` }),
    product: "Product",
    newProduct: "New product",
    cycle: "Billing cycle",
    price: "Price",
    email: "Email address",
    nobody: "Unknown",
    since: "Since",
    group: "Group of new products",
    newGroup: (server: string) => `New group “${server}”`,
    due: "Paid until",
    anniversary: "Based on the creation date",
    oneDay: "Same day for all",
    dueOn: "Day",
    invites: "Send new customers a password link",
    taken: (count: Count) =>
      plural(count, { one: `${count.text} account imported`, other: `${count.text} accounts imported` }),
    left: "Not imported",
    why: "Reason",
  },
  /** Services whose accounts are at another server by now. */
  move: {
    about: (server: string) => `For accounts that the panel has already copied from ${server}; the old accounts stay`,
    target: "New server",
    noTarget: "No other server with this panel",
    none: "No services on this server",
    /** Where the domain of a service leads. */
    leading: "Domain",
    there: "Account found",
    ready: "Ready to move",
    missing: "Not ready",
    notify: "Email customers the new server",
    notifyHint: "Not where the domain points elsewhere",
    submit: (count: Count) =>
      plural(count, { one: `Move ${count.text} service`, other: `Move ${count.text} services` }),
    moved: (count: Count) =>
      plural(count, { one: `${count.text} service moved`, other: `${count.text} services moved` }),
    left: "Not moved",
  },
};
