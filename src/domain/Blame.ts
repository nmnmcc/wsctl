/** Which part of what was sent a denial is about, so that a form says it there and not somewhere below. */
import { Array, Option, Order, pipe, Record, String } from "effect";

import { type Denial, passwordPolicy, type Rule } from "./Errors.ts";
import { hasParts } from "./Parts.ts";

/**
 * The rules about one field, by the names that calls have for it. Whoever refuses something for the sake of one of
 * several parts names that part, and a rule that is about no field alone is not here.
 */
export const fields = {
  address_area_unknown: ["area"],
  address_known: ["email"],
  address_not_encrypted: ["url", "issuer"],
  address_out_of_reach: ["url", "host", "issuer"],
  address_postcode_unknown: ["postcode"],
  admins_email_taken: ["email"],
  admins_emergency_account: ["demanded"],
  affiliates_code_taken: ["code"],
  amount_exceeds_balance: ["amount"],
  amount_exceeds_credit: ["amount"],
  amount_not_positive: ["amount"],
  articles_slug_taken: ["slug"],
  download_versions_number_taken: ["number"],
  attachment_refused: ["files"],
  attachments_too_many: ["files"],
  auth_code_required: ["authCode"],
  block_own_address: ["at"],
  blocks_domain_taken: ["at"],
  blocks_network_taken: ["at"],
  ip_ranges_apart: ["network"],
  categories_tree: ["parentId"],
  certificate_names_most: ["names", "request"],
  certificate_names_same: ["names", "request"],
  certificate_organization: ["organization"],
  certificate_place: ["placeId"],
  certificate_proof: ["proof"],
  certificate_request: ["request"],
  certificate_wildcard: ["names", "request"],
  certificate_wildcard_only: ["names", "request"],
  closing_too_early: ["closesOn"],
  code_wrong: ["code"],
  company_country_refused: ["country"],
  contacts_email_taken: ["email"],
  correction_exceeds_invoice: ["amount"],
  credentials_wrong: ["password"],
  credit_above_maximum: ["amount"],
  credit_below_minimum: ["amount"],
  currencies_decimals_final: ["decimals"],
  currencies_pkey: ["code"],
  currency_unknown: ["code", "currency"],
  customer_groups_name_taken: ["name"],
  customers_currency_final: ["currency"],
  day_not_ahead: ["until", "day", "expiresOn"],
  departments_email_taken: ["email"],
  domain_language: ["language"],
  domain_order_day: ["expiresOn"],
  domains_name_taken: ["name", "domain"],
  due_day_out_of_reach: ["day"],
  due_too_early: ["due", "until"],
  email_domain_refused: ["email"],
  end_before_begin: ["endsAt"],
  end_too_early: ["endsOn"],
  erasing_too_early: ["erasesOn", "day"],
  data_request_day: ["until"],
  exemption_unexplained: ["untaxedReason"],
  tax_id_of_another_country: ["companyTaxId"],
  field_pattern_unreadable: ["pattern"],
  fields_key_taken: ["key"],
  hooks_name_taken: ["name"],
  iban_wrong: ["number", "account"],
  identity_providers_slug_taken: ["slug"],
  tracking_links_slug_taken: ["slug"],
  former_addresses_taken: ["from"],
  bundles_slug_taken: ["slug"],
  invoice_items_credited: ["amount"],
  language_not_offered: ["language"],
  mail_filters_taken: ["value"],
  mail_templates_name_taken: ["name"],
  nameserver_unknown: ["nameservers"],
  name_differs: ["name"],
  number_given: ["next"],
  numbers_alike: ["format"],
  order_labels_name_taken: ["name"],
  password_leaked: ["password"],
  password_short: ["password"],
  password_used: ["password"],
  password_wrong: ["password"],
  payment_in_future: ["paidOn"],
  payment_without_reference: ["reference"],
  payout_below_minimum: ["amount"],
  payout_exceeds_commission: ["amount"],
  phone_pin_wrong: ["pin"],
  product_groups_slug_taken: ["slug"],
  products_slug_taken: ["slug"],
  projects_due: ["dueOn"],
  promotions_code_taken: ["code"],
  promotions_dates: ["endsOn"],
  quantity_not_offered: ["quantity"],
  redirect_exists: ["path"],
  recipient_unfit: ["recipient"],
  redirect_in_circle: ["url"],
  resumption_too_early: ["resumesOn"],
  roles_name_taken: ["name"],
  seal_unproven: ["answer"],
  servers_username: ["username"],
  staff_networks_without_own: ["staffNetworks"],
  stores_name_taken: ["name"],
  tax_rules_area_needs_country: ["country"],
  tax_rules_region_taken: ["country"],
  tax_classes_name_taken: ["name"],
  termination_before_suspension: ["terminateAfter"],
  terms_too_early: ["startsOn"],
  time_in_future: ["endedAt", "day"],
  version_in_future: ["publishedOn"],
  tlds_pkey: ["extension"],
  totp_wrong: ["code"],
  transactions_reference_taken: ["reference"],
  transactions_refund_limit: ["amount"],
  trusted_networks_network_taken: ["network"],
  users_email_taken: ["email"],
  website_unknown: ["website"],
} as const satisfies { readonly [R in Rule]?: ReadonlyArray<string> };

/** Something within what was sent, by the names that lead to it. */
interface Place {
  readonly path: string;
  readonly name: string;
  readonly value: unknown;
  readonly depth: number;
}

export const placesIn = (sent: unknown, before = "", depth = 0): ReadonlyArray<Place> => {
  const parts: ReadonlyArray<readonly [string, unknown]> = Array.isArray(sent)
    ? Array.map(sent, (value: unknown, index) => [`${index}`, value] as const)
    : hasParts(sent)
      ? Record.toEntries(sent)
      : [];
  return Array.flatMap(parts, ([name, value]) => {
    const path = `${before}${name}`;
    return [{ path, name, value, depth }, ...placesIn(value, `${path}.`, depth + 1)];
  });
};

/** The one that lies less deep than all others. Where several do, nobody knows which one was meant. */
const outermost = (places: ReadonlyArray<Place>): Option.Option<Place> =>
  pipe(
    Array.sortWith(places, ({ depth }) => depth, Order.Number),
    ([first, second]) => (first === undefined || first.depth === second?.depth ? Option.none() : Option.some(first)),
  );

/** Whether two paths end alike, as a form may hold only a part of what is sent, or have it in a part of its own. */
const isWithin = (one: string, other: string): boolean => one === other || String.endsWith(`.${other}`)(one);

/** Where a form has a part of what was sent, also if it has left that out, as it does with a secret that stays as it is. */
export const partIn = (sent: unknown, part: string): string => {
  const parent = String.replace(/\.[^.]*$/u, "")(part);
  return pipe(
    outermost(Array.filter(placesIn(sent), ({ path }) => isWithin(path, parent))),
    Option.match({ onNone: () => part, onSome: ({ path }) => path + String.slice(parent.length)(part) }),
  );
};

/** The path to what a denial is about in what was sent, if it is about one part of it. */
export const blamedIn = (denial: Denial, sent: unknown): Option.Option<string> => {
  const part = denial._tag === "Refused" || denial._tag === "NotFound" ? denial.part : undefined;
  const names: ReadonlyArray<string> =
    denial._tag === "Refused"
      ? Option.getOrElse(Record.get<string, ReadonlyArray<string>>(fields, denial.rule), () => [])
      : denial._tag === "TooMany" && denial.policy === passwordPolicy
        ? fields.password_wrong
        : [];
  const places = placesIn(sent);
  const holder =
    part === undefined
      ? Option.none()
      : outermost(Array.filter(places, ({ path }) => isWithin(path, part) || isWithin(part, path)));
  // A part that the form does not hold is no reason to look elsewhere.
  if (part !== undefined && Option.isNone(holder)) return Option.none();
  const among = Option.match(holder, {
    onNone: () => places,
    onSome: ({ path }) => Array.filter(places, (place) => String.startsWith(`${path}.`)(place.path)),
  });
  return pipe(
    Array.map(names, (name) => outermost(Array.filter(among, (place) => place.name === name))),
    Option.firstSomeOf,
    Option.orElse(() => holder),
    Option.map(({ path }) => path),
  );
};
