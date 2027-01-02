/** The words of what all pages have in common. The other languages have the same ones. */
import type { PartName } from "#domain/Places";
import type { Problem, Shape } from "#domain/Problem";
import type { Mode } from "#domain/Site";
import type { SpanName } from "#domain/Spans";

import type { Format } from "../../Format.ts";
import type { Cases } from "../../Messages.ts";
import { type Count, pluralOf } from "../../Plural.ts";

const plural = pluralOf("en");

const shape: Readonly<Record<Shape, string>> = {
  account_number: "4 to 8 digits",
  debtor_number: "5 to 9 digits, the first from 1 to 6",
  affiliate_code: "3 to 20 characters: a to z, 0 to 9",
  iban: "Check digits of the IBAN do not match",
  sepa_iban: "Not an IBAN from a SEPA country, or its check digits do not match",
  bank_letters: "Latin, Greek or Cyrillic letters required",
  address_needed: "Address required for accounts outside the European Economic Area",
  area_with_country: "State or province without its country",
  whole_account: "All required, as some permissions apply to the whole account",
  whole_india: "The tax of India is one rule for the first tax of the whole country",
  asked_in_country: "Only the first tax of a country or state can be by exact address",
  whole_member_state: "Rates published only for whole member states of the European Union",
  cart_filled: "Nothing to order",
  erased_after: "Before the account closes",
  cart_small: "Too many items for one order",
  clock_time: "Format: 14:30",
  confirmed: "Confirmation required",
  color: "Format: #0a6549",
  document_name: "{{number}} required; besides it only {{title}}, {{date}} and {{company}}",
  country: "No country or region selected",
  currency: "Three letters: EUR, JPY",
  data_parts: "Not one of the available parts",
  no_such_day: "No such day",
  day_of_what_repeats: "Only without repetition",
  email: "Not an email address",
  end_after_start: "End before the start",
  within_a_year: "More than a year after the start",
  once_at_a_server: "Only for a one-time event on a server",
  one_day: "One day at most",
  extension: "Format: .com, .jp",
  choice: "Not one of the choices",
  field_key: "Lowercase letters, digits and underscores, starting with a letter: tax_office",
  field_pattern: "Not in the format that the field requires",
  pattern: "Regular expression in the syntax of RE2, without back-references and look-around",
  seen_by_customers: "Only fields that customers see can be required",
  shown_not_secret: "Passwords cannot be printed on invoices or counted in reports",
  recipient: "Format: age1…, as age-keygen shows it",
  host_key: "Format: SHA256:…, as ssh-keygen -l shows it",
  certificate_fingerprint: "SHA-256: 32 pairs of 0–9 and A–F, with colons between them",
  key_digest: "40 to 128 characters from 0–9 and A–F",
  file_extension: "Format: .pdf",
  fixed_term: "Only with a fixed term",
  file_size: "File too large",
  file_type: "File type not accepted",
  needs_consent: "Only news or an offer, since an email about a cart needs consent",
  idn_language: "Language only for new names with characters other than a to z",
  host: "Format: example.com",
  host_below: "Only names below the domain, not @ or *",
  certificate_request: "Format: -----BEGIN CERTIFICATE REQUEST-----",
  approver: "Format: admin@, administrator@, hostmaster@, postmaster@ or webmaster@ with the domain of every name",
  certificate_authority: "Format: letsencrypt.org, or ; for none",
  report_address: "Format: mailto:security@example.com or https://example.com",
  ip_address: "Format: 203.0.113.10",
  ip_in_network: "Outside the network",
  ip_of_version: "Same IP version as the network needed",
  ip_not_before_first: "Before the first address",
  alias_alone: "No other record of the same name allowed beside a CNAME record",
  ipv4_address: "Format: 203.0.113.10",
  ipv6_address: "Format: 2001:db8::10",
  mailbox: "Only lowercase letters a to z, digits and . _ + -, or * for all addresses",
  mailbox_name: "Only lowercase letters a to z, digits and . _ + -, such as info",
  browser_key: "Key of a browser",
  site_path: "/ at the start, then only letters A to Z, digits and . _ ~ - /, such as /catalogue",
  former_address: "Path: /viewinvoice.php?id={id}",
  former_record: "Needs {id} once, or {name} where the record has a number or name",
  language: "Language such as en or pt-BR",
  registry_tag: "Letters, digits and hyphens: EXAMPLE-TAG",
  registrar_parameter: "Letters, digits and . _ : - [ ], starting with a letter or digit: X-IT-PIN",
  mail_read: "Incoming server missing",
  mail_sent: "Outgoing server missing",
  maximum_after_minimum: "Maximum below the minimum",
  network: "Format: 203.0.113.10 or 203.0.113.0/24",
  not_zero: "Amount other than zero required",
  tax_within: "Tax at most as high as the amount that it is in",
  number_format: "{NUMBER} exactly once; besides it only {YEAR}, {MONTH} and {DAY}",
  number_period: "{YEAR} required for numbers that restart each year, and {MONTH} too for each month",
  percentages: "At least one step required, each with a number and up to 100 percent",
  tax_names: "A tax rate and its name in each line: 20 VAT on Income",
  phone: "Number in the country of the address, or starting with + and the country calling code",
  promotion_code: "Letters, digits, hyphens and underscores only",
  readable: "Unreadable characters",
  return_address: "https://…, http://localhost… or com.example.app:/…, without #",
  recovery_code: "Letters and digits, 16 in all",
  second_code: "Six digits, or a recovery code of 16 characters",
  same_length: "Not the same number of digits as the other accounts",
  one_digit_longer: "Not one digit more than the other accounts",
  share: "0 to 100 percent",
  single_line: "One line only",
  six_weeks: "Six weeks at most",
  rising_steps: "First step from 0, each later one higher than the one before",
  slug: "Letters and digits, with hyphens between them",
  some_amount: "No amount entered",
  some_action: "No action selected",
  some_language: "Text required in at least one language",
  some_product: "No product or add-on selected",
  some_member: "No product or customer group selected",
  some_ground: "No reason selected",
  some_recipient: "No recipient selected",
  some_report: "No report and no export selected",
  some_text: "Text required",
  site_folder: "Only letters A to Z, digits, _ and -, with / between folders: shop/old",
  plain_name: "Letters a to z, digits and _ only, beginning with a letter",
  user_name: "Letters A to Z, digits and . _ - only",
  schedule: "Five fields: 0 3 * * *",
  license_key: "8 to 100 letters A to Z, digits, - and _, with a letter or digit at both ends",
  license_prefix: "Up to 12 capital letters A to Z and digits",
  key_name: "Letters A to Z, digits, spaces and . _ @ + - only",
  ssh_key: "Format: ssh-ed25519 AAAA…, or ssh-rsa with 2048 bits or more",
  statement_columns: "Columns for date and amount required",
  terms_accepted: "Terms of service not accepted",
  consent_given: "Consent of the registrant missing",
  ticket_number: "Ticket number as in the emails about it",
  dkim_selector: "Letters, digits, hyphens and dots: selector1",
  totp_code: "Six digits",
  totp_secret: "Key expired",
  unique: "Each only once",
  secure_address: "Format: https://…",
  word: "One word, without spaces and commas",
  vat_number: "Number in the wrong format, or its check digit does not match",
  leitweg_id: "Format: 04011000-1234512345-06, with matching check digits",
  bic: "Format: BYLADEM1001, 8 or 11 letters and digits",
  peppol_id: "Peppol ID of the account missing",
  buyer_reference: "Leitweg-ID or buyer reference required for this format",
  text_places: "The same placeholders in double braces as in the original text",
  number_pattern: "Uppercase letters, digits, hyphens, and {{number}} or {{code}}; 20 characters at most",
  web_address: "Format: https://example.com",
  page_address: "Format: https://example.com or /help/terms",
  one_file: "Exactly one file",
  measurement_id: "Format: G-ABC123DEF4",
  month: "Format: 2027-04",
  script: "Code only, without <script> and </script>",
  year: "Format: 2027",
  zone: "No time zone selected",
};

export const common = {
  details: "Details",
  all: "All",
  /** A link beside the first few of something, which leads to them all. */
  seeAll: "See all",
  new: "New",
  skip: "Skip to the content",
  menu: "Menu",
  path: "Path",
  language: "Language",
  account: "Account",
  /** The menu of whoever is signed in. */
  accountOf: (name: string) => `Account: ${name}`,
  /** In place of the name of a customer whose account was erased, and what was bought in it. */
  erased: "Erased",
  more: "More actions",
  /** Whether the pages are light or dark. */
  appearance: "Appearance",
  modes: { system: "Same as device", light: "Light", dark: "Dark" } satisfies Readonly<Record<Mode, string>>,
  notifications: "Notifications",
  signIn: "Sign in",
  signOut: "Sign out",
  signOutThere: "Sign out",
  /** Of wsctl itself. */
  source: "Source code (AGPL)",
  noWarranty: "No warranty",
  save: "Save",
  saved: "Saved",
  /** Of something that failed after somebody has gone on, before the reason. */
  notSaved: "Not saved",
  show: "Show",
  /** What is paid again and again: how often, and from which day on. */
  returning: {
    renewals: "Renewals",
    years: (n: Count): string => `Every ${n.text} years`,
    from: (every: string, day: string): string => `${every} from ${day}`,
    onceExpired: (every: string): string => `${every} from its expiry`,
    during: (every: string, days: string): string => `${every}, ${days}`,
  },
  /** Takes back what was just done. */
  undo: "Undo",
  redo: "Redo",
  undone: "Undone",
  /** What was done, in the words of the button that was pressed. */
  carriedOut: (deed: string) => `Done: ${deed}`,
  /** What a switch does, by its name. */
  /** Percentages that depend on a number, one step after the other. */
  steps: { from: "From", rate: "Percentage", add: "Add step" },
  /** The same where the question above it says what. */
  turning: { on: "Turn on", off: "Turn off" },
  turnOn: (name: string) => `Turn on “${name}”`,
  turnOff: (name: string) => `Turn off “${name}”`,
  effects: "Effects",
  moreEffects: (count: string) => `${count} more`,
  /** What was to be paid some days ago. */
  late: (days: Count): string => plural(days, { one: `${days.text} day overdue`, other: `${days.text} days overdue` }),
  /** A day on which something begins that waits for nothing else. */
  waitsUntil: (day: string): string => `Waiting until ${day}`,
  /** What is done, or what something is, before the name of what it is about. It is heard where the name is not seen beside it. */
  about: (what: string, name: string) => `${what}: ${name}`,
  /** Beside a list, before the name of what is open now. It is only heard. */
  opened: "Opened",
  /** What the numbers of a chart come to, each with the name of its bar. It is only heard. */
  numbers: {
    between: (least: string, there: string, most: string, then: string) =>
      `Lowest ${least} (${there}), highest ${most} (${then})`,
    alike: (value: string) => `The same everywhere: ${value}`,
  },
  /** The places of things in an order that people make. */
  places: {
    name: "Order",
    up: (name: string) => `Move ${name} up`,
    down: (name: string) => `Move ${name} down`,
    place: (name: string, place: Count, all: Count) => `${name}: position ${place.text} of ${all.text}`,
    /** Of the grip that a row is dragged by. Whoever uses the keyboard presses it instead. */
    grip: (name: string) => `Move ${name}`,
    lifted: (name: string) => `Moving ${name}. Arrow keys choose the position, Enter drops it, Escape cancels`,
    back: (name: string, place: Count, all: Count) => `${name} not moved, position ${place.text} of ${all.text}`,
  },
  /** What all of a list comes to, be it time, a number or an amount. */
  total: "Total",
  /** Work on several things at once. */
  several: {
    all: "Select all",
    none: "Select none",
    choose: (name: string) => `Select ${name}`,
    /** In the bar that has what can be done with them. */
    count: (number: string) => `${number} selected`,
    deed: "Selection",
    done: "Done",
    refused: "Not changed",
  },
  /** How much of a form is not saved yet. */
  /** Beside the button of a form that does without it. */
  savesItself: "Saved automatically",
  unsaved: (changes: Count): string =>
    plural(changes, { one: `${changes.text} change`, other: `${changes.text} changes` }),
  /** Before a page or a form is left that holds something that was entered and not sent. */
  discarding: {
    question: "Discard changes",
    label: "Discard",
  },
  /** Above the names of the fields that somebody is about to leave without saving them. */
  unsavedChanges: "Unsaved changes",
  /** Before somebody sends something whose session is over. */
  signedOut: "Entries stay on this page; sign-in opens in another window",
  cancel: "Cancel",
  close: "Close",
  /** Above the puzzle of a service that is not sure that a person sends a form. */
  confirmPerson: "Human verification",
  add: "Add",
  edit: "Edit",
  remove: "Delete",
  /** Takes something out of a list, where it lives on or never was more than an entry. */
  takeOut: "Remove",
  moveUp: "Move up",
  moveDown: "Move down",
  copy: "Copy",
  copyLink: "Copy link",
  copied: "Copied",
  notCopied: "Copying failed",
  back: "Back",
  search: "Search",
  any: "All",
  clear: "Clear",
  clearAll: "Clear filters",
  allBut: (what: string): string => `All but “${what}”`,
  filter: "Filters",
  /** By what a list is in order, where its columns have no heads to press. */
  order: {
    label: "Sort by",
    ascending: (name: string) => `${name}, ascending`,
    descending: (name: string) => `${name}, descending`,
  },
  otherLanguages: "Other languages",
  pages: {
    label: "Pages of this list",
    first: "First page",
    previous: "Previous page",
    next: "Next page",
    /** Which entries of the list are there, such as 51–100, and how many it has. */
    of: (range: string, all: string): string => `${range} of ${all}`,
  },
  payMethods: {
    method: "Payment method",
    added: "Added",
    state: "Status",
    valid: "Valid",
    expired: "Expired",
    unusable: "Payment provider not in use",
    name: "Name",
    way: "Payment provider",
    anyWay: "Any",
    chooseWay: "Choose the payment provider",
    month: "Month",
    year: "Year",
    address: "Separate billing address",
    keep: "Save",
    /** Beside a way to pay, for whoever wants what they pay with to be there the next time. */
    keeps: {
      kept: "Save for later payments",
      charged: "Save for automatic charges",
    },
    /** How soon the money is there that is paid with it. */
    arrives: {
      atOnce: "Immediately",
      within: (n: Count): string =>
        `Up to ${plural(n, { one: `${n.text} working day`, other: `${n.text} working days` })}`,
    },
    add: "New payment method",
    addWith: (provider: string) => `Add with ${provider}`,
    edit: "Edit payment method",
    question: (method: string) => `Delete ${method}`,
    consequence: "No longer charged",
    pending: "Waiting for the bank",
    failed: "Payment method not saved",
  },
  /** How the invoices of an account are paid by themselves. */
  charging: {
    title: "Settings",
    automatic: "Automatic charges",
    /** Instead of all that is about charges, for whom it was agreed. */
    byHand: "Manual payment agreed",
    notice: "Notice before a charge",
    days: "days",
    day: "Charge on day of the month",
    /** There is no such day. */
    whenDue: "When due",
    limit: "Limit per charge",
    /** There is no notice, or no limit. */
    none: "None",
    next: "After a decline, charge the next one",
    usesCredit: "Use credit for new invoices",
  },
  /** From when on something is wrong with the network, or will be. */
  issue: {
    since: (moment: string): string => `Since ${moment}`,
    planned: (moment: string): string => `Scheduled from ${moment}`,
  },
  /** What something costs from a day on. */
  priceFrom: (price: string, day: string) => `${price} from ${day}`,
  priceOtherwise: (price: string) => `Otherwise ${price}`,
  priceGuaranteedUntil: "Price guaranteed until",
  /** What limits an amount. */
  amounts: { least: "At least", most: "At most" },
  /** Which days something is about. */
  spans: {
    label: "Period",
    names: {
      this_month: "This month",
      last_month: "Last month",
      this_quarter: "This quarter",
      this_year: "This year",
      twelve_months: "Last 12 months",
    } satisfies Readonly<Record<SpanName, string>>,
    byDays: "Custom period",
    from: "From",
    until: "Until",
  },
  retry: "Try again",
  providerUnavailable: "No response from the payment provider",
  loading: "Loading…",
  /** What a page tells before its scripts have started: that a press is kept, or that they never will. */
  early: {
    held: "Page loading, action queued",
    stuck: "JavaScript missing or turned off: buttons and forms do not work",
  },
  yes: "Yes",
  no: "No",
  none: "None",
  /** Stands where nobody has answered yet, which is no answer. */
  notGiven: "Not given",
  optional: "(optional)",
  /** A choice that has not been made yet. */
  choose: "Choose",
  /** Stands in the empty field for a secret that is stored and never shown. */
  stored: "Stored",
  error: "Error",
  reveal: "Show characters",
  nothing: "Nothing",
  notFound: "Nothing found",
  missingPage: "Page not found",
  notThere: "Does not exist",
  forbiddenPage: "No access",
  einvoice: {
    title: "E-invoices",
    /** One of them, of one document. */
    file: "E-invoice",
    format: "Invoice format",
    /** What an account receives that has not chosen, by the name of what the operator sends. */
    usual: (format: string) => `Default: ${format}`,
    leitwegId: "Leitweg-ID",
    reference: "Buyer reference",
    systemAddress: "Address at the national invoice system",
    peppol: "Receives through Peppol",
    peppolScheme: "Scheme",
    peppolValue: "Peppol ID",
    ubl: "XML (UBL)",
    cii: "XML (CII)",
  },
  country: "Country or region",
  street: "Street address",
  /** Where the city is part of it. */
  address: "Address",
  /** Beside a part of an address that is still empty. Nobody can know that every address has it. */
  usualPart: "Empty only if the address has none",
  phoneHint: "National, or with + and country code",
  /** How a number without a calling code was understood. */
  phoneRead: (number: string) => `Saved as ${number}`,
  /** What people call the parts of an address, which depends on the country. */
  place: {
    area: "Area",
    city: "City or town",
    cep: "CEP",
    county: "County",
    department: "Department",
    district: "District",
    do_si: "Province or city (do/si)",
    eircode: "Eircode",
    emirate: "Emirate",
    island: "Island",
    neighborhood: "Neighbourhood",
    oblast: "Region (oblast)",
    parish: "Parish",
    pin: "PIN code",
    post_town: "Post town",
    postal: "Postal code",
    prefecture: "Prefecture",
    province: "Province",
    region: "Region",
    sorting_code: "Sorting code",
    state: "State",
    suburb: "Suburb",
    townland: "Townland",
    village_township: "Village or township",
    zip: "ZIP code",
  } satisfies Readonly<Record<PartName, string>>,
  /** The messages of a ticket, as both sides see them. */
  conversation: {
    label: "Messages",
    earlier: (count: string): string => `Earlier messages (${count})`,
    /** What was written in a ticket before its work became a project. */
    ofTicket: (number: string, count: string): string => `Messages in ticket ${number} (${count})`,
    stale: "No connection; new messages not shown",
    edited: "Edited",
    formerNumbers: (count: Count) => plural(count, { one: "Previous number", other: "Previous numbers" }),
  },
  /** A project, as both sides see it. */
  project: {
    service: "Related product",
    draft: "Draft",
    assignee: "Assigned to",
    checklist: "Checklist",
    limit: "Limit",
    rate: "Rate",
    hourly: (price: string): string => `${price} per hour`,
    price: "Price",
    start: "Start",
    billed: "Billed",
    nextInvoice: "Next invoice",
    progress: (done: Count, tasks: Count): string =>
      plural(tasks, {
        one: `${done.text} of ${tasks.text} task done`,
        other: `${done.text} of ${tasks.text} tasks done`,
      }),
    noTasks: "No tasks",
    dueOn: "Due",
    done: "Done",
    undone: "Not done",
    task: "Task",
    who: "Person",
    began: "Started",
    duration: "Time",
    altogether: "Total",
  },
  /** The field for a text with Markdown. */
  writing: {
    seek: "Search by name",
    marks: "Formatting",
    bold: "Bold",
    italic: "Italic",
    heading: "Heading",
    code: "Code",
    link: "Link",
    list: "List",
    quote: "Quote",
    preview: "Preview",
    /** Who hears of what is written, as it names them. */
    told: (names: string): string => `Email to ${names}`,
    /** Behind an @ stands somebody who may not read what is written. */
    unseen: (name: string): string => `${name} has no access here and is not notified`,
    /** Behind an @ stands a name that nobody has. */
    nobody: (name: string): string => `Nobody is called “${name}”`,
    quoteFrom: "Quote a message",
    insert: "Insert",
    /** Below a text, blank or not, that would be there again after the page was closed. */
    kept: "Drafts are kept in this browser",
  },
  /** Another plan, another term or other options for a running service. */
  change: {
    /** What a service becomes with a renewal, if that is planned. */
    coming: (plan: string) => `Changes to ${plan}`,
    cycle: "Billed",
    dueNow: "Due now",
    plan: "Plan",
    after: "Price from then on",
    none: "No other plan or term",
    options: "Options",
    priced: (name: string, price: string) => `${name} (${price})`,
    atLeast: (least: string): string => `At least ${least}`,
    between: (least: string, most: string): string => `From ${least} to ${most}`,
    inSteps: (range: string, step: string): string => `${range}, in steps of ${step}`,
    each: (price: string) => `${price} each`,
  },
  /** Files that come with a message. There can always be several. */
  files: {
    add: "Add files",
    remove: (name: string): string => `Remove ${name}`,
    hint: (most: string, size: string, types: string): string => `Up to ${most} files, ${size} each: ${types}`,
    choose: "Choose a file",
    one: (size: string): string => `At most ${size}`,
  },
  /** Why something could not be shown or done, apart from the rules. */
  failure: {
    title: "Error",
    invalid: "Form incomplete or invalid",
    tooLarge: "Upload too large",
    outdated: "Page out of date after an update",
    unreachable: "No connection to the server",
    broken: "Server error",
  },
  problem: (format: Format): Cases<Problem> => ({
    Missing: () => "Required",
    TooShort: ({ least }) =>
      plural(format.count(least), {
        one: `At least ${format.number(least)} character`,
        other: `At least ${format.number(least)} characters`,
      }),
    TooLong: ({ most }) =>
      plural(format.count(most), {
        one: `At most ${format.number(most)} character`,
        other: `At most ${format.number(most)} characters`,
      }),
    TooFew: ({ least }) =>
      plural(format.count(least), {
        one: `At least ${format.number(least)} entry`,
        other: `At least ${format.number(least)} entries`,
      }),
    TooMany: ({ most }) =>
      plural(format.count(most), {
        one: `At most ${format.number(most)} entry`,
        other: `At most ${format.number(most)} entries`,
      }),
    TooSmall: ({ least }) => `At least ${format.number(least)}`,
    OutOfRange: ({ least, most }) => `${format.number(least)} to ${format.number(most)}`,
    NotPositive: () => "More than zero",
    NotWhole: () => "Whole number",
    NotNumber: () => `Number such as ${format.number(1234.5)}`,
    TooPrecise: ({ most }) =>
      most === 0
        ? "No decimal places"
        : plural(format.count(most), {
            one: `At most ${format.number(most)} decimal place`,
            other: `At most ${format.number(most)} decimal places`,
          }),
    Misshapen: ({ shape: expected }) => shape[expected],
    NotLike: ({ like }) => `Format: ${like}`,
    WrongLine: ({ line, shape: expected, text }) => `Line ${format.number(line)}, “${text}”: ${shape[expected]}`,
    Unknown: () => "Not possible here",
  }),
};
export type Common = typeof common;
