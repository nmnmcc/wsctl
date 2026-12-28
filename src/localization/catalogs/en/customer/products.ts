/** All that a customer has and had in one list. */

export const products = {
  all: "All",
  /** The parts of the list. */
  parts: { website: "Websites", domain: "Domains", service: "Services", ended: "Ended" },
  /** What one of them is. */
  kinds: { website: "Website", domain: "Domain", service: "Service" },
  name: "Name",
  kind: "Type",
  used: "Usage",
  /** Whether it renews itself, as the head of a narrow column. */
  automatic: "Auto",
  on: "On",
  off: "Off",
  /** Paid for only once. */
  once: "One-time",
  search: "Name or domain",
  renewals: { automatic: "Automatic", manual: "Manual", soon: (days: string) => `Within ${days} days` },
  /** What the list and each of its parts say while they have nothing. */
  none: {
    all: "No products",
    website: "No websites",
    domain: "No domains",
    service: "No services",
    ended: "No ended products",
  },
  export: "Export",
  renew: "Renew",
  turnOn: "Turn on auto-renewal",
  turnOff: "Turn off auto-renewal",
  /** What follows when several do not renew themselves any more. */
  turnedOff: "Each ends at the end of its paid term",
  domainSettings: "Domain settings",
  /** What a domain costs that is renewed for several years at once. */
  perYears: (price: string, years: string) => `${price} / ${years} years`,
  newPrice: (price: string) => `New price: ${price}`,
};
