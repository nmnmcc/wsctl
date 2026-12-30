/** What the use of a service costs that is paid for by how much of it there is. */
export const metering = {
  title: "Billing by usage",
  measured: "Measured",
  used: "Used",
  included: "Included",
  includedMonthly: "Included per month",
  /** What a unit costs. Of what is there at a time it is the price for a month, and of what goes through for all of it. */
  each: {
    disk: (price: string) => `${price} per GB and month`,
    traffic: (price: string) => `${price} per GB`,
    websites: (price: string) => `${price} per website and month`,
    mailboxes: (price: string) => `${price} per mailbox and month`,
    databases: (price: string) => `${price} per database and month`,
  },
  beyond: (price: string, quantity: string) => `${price} beyond ${quantity}`,
  cost: "Cost",
  untilNow: "This month so far",
  period: "Period",
  past: "Past usage",
  limit: "Limit per month",
  limitHint: "Excluding added taxes",
  noLimit: "No limit",
  tellsAt: (amount: string) => `Email at ${amount}`,
  stopsAt: (amount: string) => `Suspension at ${amount}`,
  stops: "Suspend at the limit",
  setLimit: "Set limit",
  schemes: { graduated: "Each step at its own price", reached: "Everything at the price of the step reached" },
};
export type MeteringWords = typeof metering;
