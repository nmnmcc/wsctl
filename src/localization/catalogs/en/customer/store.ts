/** What is on sale, how it is put together, and how it is ordered. */
import { type Count, pluralOf } from "../../../Plural.ts";

const plural = pluralOf("en");

export const store = {
  about: (company: string) => `Products and prices of ${company}`,
  nothing: "No products",
  soldOut: "Sold out",
  /** What stands on the page of a product that is sold out, for whoever waits for it. */
  wait: {
    stock: "In stock",
    arrival: "Available from",
    waiting: "Waiting",
    keeping: "Reservation",
    title: "Notification when available",
    join: "Join waiting list",
    atMost: (count: string): string => `At most ${count}`,
    sent: (email: string): string => `Confirmation link sent to ${email}`,
    joined: "On the waiting list",
    place: "Place",
    leave: "Leave waiting list",
    kept: (until: string): string => `Reserved until ${until}`,
    over: "Reservation ended",
  },
  order: "Order",
  orderOne: (name: string): string => `Order ${name}`,
  all: "All",
  name: "Name",
  category: "Category",
  currency: "Currency",
  specifications: "Specifications",
  trait: (name: string, value: string): string => `${name}: ${value}`,
  included: "Included",
  without: "Not included",
  from: (price: string): string => `from ${price}`,
  /** Below a price that is struck through, which the store shows where something has become cheaper. */
  lowestBefore: "Lowest price of the 30 days before",
  setupFee: (price: string): string => `plus ${price} setup fee`,
  setup: (price: string): string => `${price} setup fee`,
  plus: (name: string, added: string): string => `${name} (+ ${added})`,
  billed: "Term",
  /** How one gets into a server. */
  signIn: { title: "Sign-in", publicKey: "Public key", publicKeyHint: "ED25519 or RSA", password: "Password" },
  lasts: "Duration",
  /** What happens to something that lasts some days only. */
  term: { begin: "Setup", reminder: "Reminder", end: "Deletion" },
  payments: (n: Count): string =>
    plural(n, {
      one: `${n.text} payment, then paid in full`,
      other: `${n.text} payments, then paid in full`,
    }),
  endsAfter: (n: Count): string => plural(n, { one: `Ends after ${n.text} day`, other: `Ends after ${n.text} days` }),
  addons: "Add-ons",
  recommended: "Goes well with it",
  /** Products and domains that are sold together at a price of their own. */
  bundles: {
    title: "Bundles",
    one: "Bundle",
    contents: "Contents",
    /** What the parts cost by themselves. */
    apart: (price: string): string => `${price} separately`,
    endsOn: "Available until",
    renewals: { title: "Renewals", reduced: "With the same discount", usual: "At the usual price" },
  },
  put: "Add to cart",
  copyReferral: "Copy affiliate link",
  /** Parts of the form in which something is not as the link to the page wants it. */
  linkedNoMore: (parts: string): string => `No longer offered as linked: ${parts}`,
  /** Leads from a domain that is in the cart to the plans for it. */
  addHosting: "Add hosting",
  taxed: (taxes: string): string => `Including ${taxes}`,
  untaxed: (taxes: string): string => `Plus ${taxes}`,
  tax: (name: string, rate: string): string => `${name} ${rate}`,
  /** The taxes on what is listed, where not all of it has the same ones. */
  byProduct: (taxes: string): string => `${taxes}, depending on the product`,
  /** Where each city can have a rate of its own, and only the country of the reader is known. */
  byAddress: (taxes: string): string => `${taxes}, depending on the exact address`,
  /** With the country that a visitor is taken to be in. */
  taxIn: (tax: string, country: string): string => `${tax}, ${country}`,
  noTaxes: "No taxes",
  listed: { label: "Prices", with_taxes: "With taxes", without_taxes: "Without taxes" },
  /** What leads to an order, step by step. */
  stages: { configure: "Configuration", checkout: "Checkout", done: "Order" },
  bill: {
    title: "Order",
    subtotal: "Subtotal",
    due: "Due",
    /** Instead of an amount, as long as a bundle has a domain without a name. */
    byDomain: "Depends on the domain",
    referral: (code: string): string => `Recommended by ${code}`,
    year: "12-month total",
  },
  year: {
    title: "Price details",
    span: "12 months",
    item: "Item",
    dates: (cycle: string): string => `Payment dates: ${cycle}`,
    count: "Payments",
    each: "Each",
  },
  domain: {
    about: (company: string) => `Domain search, registration and transfer at ${company}`,
    title: "Domain",
    fromCart: "From the cart",
    source: "Domain",
    sources: {
      register: "Registration",
      transfer: "Transfer",
      own: "Existing domain",
      temporary: "Temporary address",
    },
    name: "Domain name",
    nameHint: "Such as example.com",
    /** What the records of a domain say that somebody has elsewhere, and what they have to say. */
    records: { type: "Record", now: "Current", target: "Target" },
    hostname: "Host name",
    hostnameHint: "Such as server1.example.com",
    hostnamesHint: (most: string): string => `One server per line, ${most} at most`,
    temporaryHint: (least: string, most: string): string => `${least} to ${most} characters: a–z, 0–9 and hyphens`,
    wanted: "Name or words",
    /** Something was typed, and none of what was found for it was taken. */
    chooseOne: "Choose a name",
    state: "Status",
    /** While its registry has not answered yet. */
    asking: "Being checked",
    states: {
      available: "Available",
      premium: "Premium",
      taken: "Taken",
      stuck: "Cannot be moved today",
      unknown: "Checked after ordering",
      not_offered: "Not offered",
      misfit: "Wrong length",
      ascii_only: "Letters a to z only",
      letters: "Characters not supported",
    },
    lengths: (extension: string, shortest: number, longest: number): string =>
      `Names with ${extension} have ${shortest} to ${longest} characters before it`,
    takes: (extension: string, letters: string): string => `Possible with ${extension}: ${letters}`,
    whois: "WHOIS",
    whoisWays: {
      register: (price: string): string => `Register ${price}`,
      transfer: (price: string): string => `Transfer ${price}`,
    },
    /** Of a name that somebody else has. A mail tells of the first day on which it is free. */
    watch: {
      start: "Notify when available",
      stop: "Stop notification",
      started: "Email on the day the domain becomes available",
      title: "Watched domains",
      since: "Since",
      end: "Stop",
    },
    price: "Price",
    term: (price: string, n: Count): string =>
      plural(n, { one: `${price} for ${n.text} year`, other: `${price} for ${n.text} years` }),
    add: "Add",
    addOne: (name: string): string => `Add ${name}`,
    added: "Added",
    take: "Select",
    takeOne: (name: string): string => `Select ${name}`,
    chosen: "Selected",
    chosenOne: (name: string): string => `Selected: ${name}`,
    /** Says that an answer is there, for whoever does not see the list. */
    found: (all: Count, free: Count): string =>
      plural(all, {
        one: `${all.text} domain, ${free.text} available`,
        other: `${all.text} domains, ${free.text} available`,
      }),
    premiumTerm: (price: string, renewal: string): string => `${price} for the first year, then ${renewal} per year`,
    /** Names that come near to the wanted one. */
    similar: "Similar",
    /** The name as registries know it, such as xn--tchter-wxa.de. */
    code: "Code",
    length: "Length",
    anyLength: "Any",
    upTo: (n: Count): string => `Up to ${n.text} characters`,
    ask: "Ask",
    bring: "Transfer",
    bringOne: (name: string): string => `Transfer ${name}`,
    bringTitle: "Transfer domain",
    /** Many domains at once, as somebody writes or pastes them. */
    many: {
      title: "Bulk search",
      names: "Domains",
      hint: (most: string): string => `One per line, at most ${most}`,
      /** What a name without an extension gets. */
      extension: "Extension if none is given",
      deed: "Action",
      remove: "Remove",
      /** Of a name that somebody has who could bring it here. */
      transferable: "Transfer possible",
      /** In a sum, for all of a kind together. */
      kinds: {
        register: (n: Count): string =>
          plural(n, { one: `Registration, ${n.text} domain`, other: `Registration, ${n.text} domains` }),
        transfer: (n: Count): string =>
          plural(n, { one: `Transfer, ${n.text} domain`, other: `Transfer, ${n.text} domains` }),
      },
      /** Leaves only those of a kind chosen. */
      only: {
        register: (number: string): string => `Registration ${number}`,
        transfer: (number: string): string => `Transfer ${number}`,
      },
      /** What in the list cannot be looked up. */
      others: (list: string): string => `Not domain names: ${list}`,
    },
    extension: "Extension",
    register: "Registration",
    transfer: "Transfer",
    renew: "Renewal",
    /** What a domain costs once its registry has shut it. */
    redemption: "Redemption",
    /** How long an expired domain is renewed at the usual price. */
    grace: "Grace period",
    letters: "Characters",
    allLetters: "All scripts",
    plainLetters: "a–z",
    yearsOffered: "Years",
    fromYears: (least: string, most: string): string => (least === most ? least : `${least}–${most}`),
    noExtensions: "No domains on sale",
    noExtension: "Extension not offered",
    noKind: {
      register: "Registration not offered for this extension",
      transfer: "Transfer not offered for this extension",
    },
    authCode: "Transfer code",
    authCodeHint: "Auth code or EPP code",
    /** What decides whether a domain can come here from another registrar, as its registry tells. */
    arrival: {
      check: "Check",
      found: "On record",
      result: "Result",
      checks: {
        lock: "Transfer lock",
        registered: "Registered on",
        transferred: "Last transfer",
        expiry: "Expires on",
      },
      none: "None",
      passed: "Passed",
      /** Of a lock. Whoever has the domain can take it off after the order as well. */
      open: "To unlock at the current registrar, before or after the order",
      failed: "Not passed",
      payment: "Payment",
      until: "Transferred by",
      expiry: "New expiry",
    },
    noLanguage: "Not given",
    years: "Term",
    yearsOf: (name: string): string => `Term of ${name}`,
    nameservers: "Name servers",
    nameserversHint: "One per line, at least two; empty: default name servers",
    category: "Category",
  },
  /** Domains that somebody pays for by their names, whoever has them. */
  renew: {
    title: "Renew domain",
    about: (company: string): string => `Domain renewal at ${company}, without signing in`,
    stays: "Renewal only, whoever has the domain keeps it",
    expires: "Expires on",
    until: "New expiry",
    years: (name: string): string => `Years for ${name}`,
  },
  cart: {
    title: "Cart",
    holding: (n: Count): string => plural(n, { one: `Cart, ${n.text} item`, other: `Cart, ${n.text} items` }),
    empty: "Cart empty",
    toStore: "Go to the store",
    inside: "In the cart",
    added: "Added to the cart",
    remove: (name: string) => `Remove ${name}`,
    edit: (name: string) => `Edit ${name}`,
    update: "Update cart",
    more: "More options",
    moreOf: (name: string): string => `More options for ${name}`,
    removed: (name: string): string => `Removed ${name}`,
    /** The same of a part of a bundle, whose price was only for all of them. */
    unbundled: (name: string, bundle: string, amount: string): string =>
      `Removed ${name}, ${bundle} discount of ${amount} lost`,
    years: (n: Count): string => plural(n, { one: `${n.text} year`, other: `${n.text} years` }),
    checkOut: "Checkout",
    checkOutFor: (amount: string): string => `Checkout ${amount}`,
    code: "Promotion code",
    codeUsed: (code: string): string => `Promotion code ${code}`,
    codeKept: (code: string): string => `Promotion code ${code} in the cart`,
    apply: "Apply",
  },
  checkout: {
    toCart: "Edit cart",
    details: "Details",
    invoice: "Invoice",
    buyer: { title: "Buyer", person: "Individual", company: "Company" },
    withoutAccount: "New account",
    notSignedIn: "Not signed in",
    stopped: (n: Count): string =>
      plural(n, {
        one: `Nothing charged, ${n.text} item cannot be ordered`,
        other: `Nothing charged, ${n.text} items cannot be ordered`,
      }),
    repriced: (before: string, now: string): string => `Nothing charged, price changed from ${before} to ${now}`,
    replace: "Replace",
    replaceBy: (name: string): string => `Replace by ${name}`,
    confirmedOnly: "Only with a confirmed email address",
    noAccount: "No account selected",
    registrant: {
      title: "Registrant of the domains",
      above: "As above",
      kept: "As in the account",
      other: "Other details",
      allowed: "The registrant has agreed",
    },
    notes: "Notes",
    orderFree: "Order",
    pay: (amount: string): string => `Order and pay ${amount}`,
    payFromCredit: (amount: string): string => `Order and pay ${amount} from credit`,
    sendLink: "Order and send payment link",
    handOn: "Payment link or quote",
    sendQuote: "Send quote",
    quoteSent: "Quote sent",
  },
};
