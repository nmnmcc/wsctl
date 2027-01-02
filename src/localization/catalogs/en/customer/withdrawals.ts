/** What private customers read when they withdraw from a contract, and before they order. */
import { type Count, pluralOf } from "../../../Plural.ts";

const plural = pluralOf("en");

export const withdrawals = {
  /** What leads to the withdrawal, and what makes it. The law names both words. */
  link: "Withdraw from contract",
  confirm: "Confirm withdrawal",
  right: "Right of withdrawal",
  until: "Possible until",
  empty: "No contract to withdraw from",
  made: "Withdrawals",
  madeAt: "Submitted",
  signIn: "Sign in to withdraw from a contract",
  used: "Used",
  /** What stays paid of the fee for setting it up. */
  setup: "Setup fee, kept",
  paid: "Paid",
  receipt: "Acknowledgement to",
  by: "Name",
  received: "Withdrawal received",
  instructions: "Instructions on withdrawal",
  waiting: "Starts after the withdrawal period",
  starts: (day: string): string => `Starts on ${day}`,
  beginNow: "Start now",
  begun: "Start requested",
  /** Beside the box, with the new domains that somebody else can still take until then, if there are any. */
  otherwise: (day: string, unreserved: string | null): string =>
    unreserved === null
      ? `Otherwise the order starts on ${day} at the earliest`
      : `Otherwise the order starts on ${day} at the earliest. Neither registered nor reserved until then: ${unreserved}`,
  must: "Needed for this order",
  order: (order: string): string => `Order ${order}`,
  /** What of an order nobody can withdraw from. */
  exempt: (names: string): string => `No right of withdrawal: ${names}`,
  countries: (names: string): string => `Applies in: ${names}`,
  days: (n: Count): string =>
    plural(n, { one: `Right of withdrawal: ${n.text} day`, other: `Right of withdrawal: ${n.text} days` }),
  kind: {
    service: "Order",
    change: "Plan change",
    renewal: "Renewal",
    domain: "Domain",
    domain_renewal: "Domain renewal",
  },
  standing: { open: "Possible", done: "Performed in full", exempt: "No right of withdrawal", ended: "Ended" },
};
