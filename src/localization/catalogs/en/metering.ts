/** What the use of a service costs that is paid for by how much of it there is. */
export const metering = {
  title: "Billing by usage",
  measured: "Measured",
  used: "Used",
  included: "Included",
  includedMonthly: "Included per month",
  perUnit: (price: string, unit: string) => `${price} / ${unit}`,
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
