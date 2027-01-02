/**
 * What an operation answers when it is not carried out. None of it is a mistake of wsctl's, which would be reported.
 */
import { Effect, ErrorReporter, Schema, Struct } from "effect";

import { Puzzle } from "./Captcha.ts";
import { Problem } from "./Problem.ts";
import { CountryCode } from "./Text.ts";

/**
 * Rules the database enforces, named as the constraints and triggers that do.
 * Nothing checks them in advance: the database has the last word.
 */
export const StoredRule = Schema.Literals([
  "users_email_taken",
  "customers_credit_covers",
  "customers_currency_final",
  "customer_groups_name_taken",
  "contacts_email_taken",
  "contacts_user_once",
  "passkeys_credential_taken",
  "admins_email_taken",
  "admins_full_access",
  "admins_emergency_account",
  "roles_name_taken",
  "stores_name_taken",
  "currencies_pkey",
  "currencies_one_default",
  "currencies_default_stays",
  "currencies_decimals_final",
  "product_groups_slug_taken",
  "products_feature",
  "fields_key_taken",
  "fields_origin",
  "fields_on_invoice",
  "products_slug_taken",
  "articles_slug_taken",
  "own_pages_slug_taken",
  "own_pages_use_taken",
  "download_versions_number_taken",
  "products_in_stock",
  "product_upgrades_panel",
  "options_quantities",
  "option_value_not_offered",
  "order_labels_name_taken",
  "licenses_key_taken",
  "order_not_withdrawn",
  "promotions_code_taken",
  "promotions_dates",
  "tax_rules_area_needs_country",
  "tax_rules_region_taken",
  "tax_classes_name_taken",
  "tlds_pkey",
  "categories_tree",
  "departments_email_taken",
  "services_address_taken",
  "services_depth",
  "services_account_taken",
  "account_has_data",
  "services_panel",
  "blocks_domain_taken",
  "blocks_network_taken",
  "trusted_networks_network_taken",
  "ip_assignments_ip_taken",
  /** Two ranges give out the same address, so that each would count it as free. */
  "ip_ranges_apart",
  "ticket_statuses_meaning",
  "ticket_statuses_name",
  "mail_accounts_read_once",
  "mail_filters_taken",
  "mail_templates_name_taken",
  "domains_name_taken",
  "hooks_name_taken",
  "todos_one_open",
  "cancel_requests_one_open",
  "affiliates_one_per_customer",
  "affiliates_code_taken",
  "tracking_links_slug_taken",
  "former_addresses_taken",
  "bundles_slug_taken",
  "invoice_items_credited",
  "invoice_items_funds",
  "corrections_number_taken",
  "self_billings_number_taken",
  "invoices_final",
  "invoices_number_taken",
  "invoices_total",
  "invoices_transition",
  "transactions_refund_limit",
  "transactions_reference_taken",
  "record_needed",
  "project_statuses_name",
  "project_statuses_meaning",
  "time_entries_one_running",
  "time_entries_billed",
  "projects_billed",
  "projects_due",
  "identity_providers_slug_taken",
  "identities_taken",
  "identities_one_each",
  "in_use",
  "invoices_stay",
  "accounts_currency_differs",
]);

/** Rules the program enforces. */
export const ProgramRule = Schema.Literals([
  "account_closed",
  "account_in_use",
  "account_open",
  "closing_too_early",
  "erasing_too_early",
  "erasure_untold",
  "data_request_waiting",
  "data_request_over",
  "data_request_day",
  /** Nobody has asked for it on a day that is still to come. */
  "data_asked_in_future",
  "name_differs",
  "action_not_offered",
  "account_has_credit",
  "account_has_payouts",
  "account_disputed",
  "accounts_grown_together",
  "accounts_same",
  "action_in_progress",
  "no_free_ip_address",
  "ip_address_not_in_range",
  "address_area_unknown",
  "address_not_encrypted",
  "address_known",
  "address_out_of_reach",
  "address_part_missing",
  "address_postcode_unknown",
  "address_unknown",
  "account_marked",
  "address_unproven",
  "addon_not_offered",
  "affiliate_is_customer",
  "affiliate_unknown",
  "affiliates_disabled",
  "affiliate_stopped",
  "affiliates_invited",
  "terms_too_early",
  "amount_exceeds_balance",
  "amount_exceeds_credit",
  "amount_not_positive",
  "article_original",
  "attachment_refused",
  "attachments_too_many",
  "backup_directory_missing",
  "sftp_key_missing",
  "recipient_unfit",
  /** Nobody has shown that they have the private key for which backups are to be sealed. */
  "seal_unproven",
  /**
   * The private key that somebody entered is none, or not the one that they have to show. Only their browser sees it. It
   * is blamed on no field, as a form forgets a wrong secret, and who typed this one from paper looks for the wrong letter.
   */
  "private_key_wrong",
  "work_paused",
  /** There is no server that takes the files of reports. */
  "delivery_server_missing",
  /** Something goes there regularly. */
  "canned_reply_in_use",
  "delivery_server_in_use",
  "bank_entry_settled",
  "documents_too_many",
  "watched_too_many",
  "backup_gives_way",
  "snapshots_full",
  "relocation_doubted",
  "relocation_over",
  /** The other server has no account with the domain and the username of the service. */
  "relocation_account_missing",
  "relocation_shared",
  "relocation_temporary",
  "relocation_unready",
  "servers_username",
  "text_places_wrong",
  "auth_code_required",
  "block_own_address",
  "books_month_running",
  /** It lasts until today or longer. */
  "tax_period_running",
  /** Which periods and which taxes it is about stays as it is. */
  "tax_return_filed",
  "books_not_set_up",
  "report_not_divided",
  "report_too_long",
  "books_nothing_open",
  "books_rate_without_account",
  "campaign_not_in_state",
  /** No mail template comes from there. */
  "sender_not_offered",
  "files_for_one_customer",
  "cancellation_not_offered",
  "certificate_checked",
  "code_wrong",
  "contact_not_member",
  "payer_without_address",
  "self_billing_disabled",
  "supplier_without_address",
  /** An accountant has the expense in the books of its month. */
  "expense_handed_over",
  "supplier_invoice_entered",
  "correction_exceeds_invoice",
  "credentials_wrong",
  "credit_above_maximum",
  "credit_below_minimum",
  "credit_needs_order",
  "currency_not_offered",
  "currency_unknown",
  "currency_without_rate",
  "cycle_not_offered",
  "datev_not_set_up",
  "datev_span_in_two_years",
  "debtors_not_set_up",
  "department_closed",
  "domain_extra_missing",
  "domain_extra_not_offered",
  "domain_not_available",
  "certificate_applicant",
  "certificate_names_most",
  "certificate_names_same",
  "certificate_not_under_way",
  "certificate_organization",
  "certificate_place",
  "certificate_proof",
  "certificate_request",
  "certificate_unpaid",
  "certificate_wildcard",
  "certificate_wildcard_only",
  "domain_not_in_state",
  "domain_order_day",
  "todo_ends_with_domain",
  /** Something newer was done with the same thing, so nobody knows any more what would be so again. */
  "undo_overtaken",
  "domain_key_unseen",
  "domain_signed",
  "nameserver_unknown",
  "domain_of_website",
  "domain_hosted",
  "domain_hosted_own",
  "domain_not_offered",
  "domain_misfit",
  "domain_ascii_only",
  "domain_letters",
  "domain_language",
  "premium_yearly",
  "domain_not_renewable",
  "name_not_renewable",
  "redirect_exists",
  "redirect_in_circle",
  "notices_not_allowed",
  "domain_required",
  "download_empty",
  /** Readers would find a page with nothing but its name. */
  "page_empty",
  /** A version of a file came out on a day that is to come. */
  "version_in_future",
  "file_missing",
  "file_not_stored",
  "file_waiting",
  "file_unscanned",
  "file_held",
  "file_not_written",
  "file_not_read",
  "files_not_listed",
  "file_not_removed",
  "signature_not_wanted",
  "mail_not_repeatable",
  "draft_keeps_no_line",
  "draft_not_for_others",
  "billable_recurs",
  "due_day_out_of_reach",
  "handover_day_out_of_reach",
  "day_not_ahead",
  "due_too_early",
  "end_decided",
  "end_too_early",
  "resumption_too_early",
  "email_not_verified",
  "language_not_offered",
  "gateway_disabled",
  "gateway_unknown",
  "gateway_currency",
  "gateway_currencies",
  "handover_addon",
  "handover_one_user",
  "handover_other_currency",
  "handover_to_owner",
  "first_invoice_unpaid",
  "invitation_not_open",
  "invoice_covers_time",
  "invoice_not_draft",
  "invoice_not_final",
  "invoice_not_unpaid",
  "invoice_unknown",
  "dispute_not_answerable",
  "currency_not_published",
  "tax_rate_not_published",
  "invoice_on_hold",
  "invoice_renewal_exists",
  "invoice_sells_credit",
  "joint_payments_disabled",
  "link_expired",
  "entry_links_off",
  "entry_links_refused",
  "elsewhere_failed",
  /** Whoever was to show there that it is them has come back with another account. */
  "elsewhere_other",
  /** The service of the company says that somebody is in no group that has a role here. */
  "no_role_there",
  /** An account is no way in on the day on which the service of the company does not answer. */
  "emergency_unfit",
  "change_billed",
  "phone_pin_off",
  "phone_pin_wrong",
  /** A mail server was reached, but not with the encryption that was chosen for it. */
  "mail_server_without_tls",
  "mail_server_without_starttls",
  "mail_server_silent",
  "module_refused",
  "module_settings_incomplete",
  "module_settings_unfit",
  "module_unavailable",
  "merchant_differs",
  "module_unreachable",
  "news_subject_out",
  "nothing_to_invoice",
  "number_given",
  "numbers_alike",
  "only_staff",
  "option_quantity_out_of_range",
  "order_brings_nothing_back",
  "order_has_no_failure",
  "order_is_pending",
  "order_label_unfit",
  "order_not_pending",
  "order_not_cancellable",
  "order_not_refunded",
  "order_not_waiting",
  "begin_not_requested",
  "contract_part_not_open",
  "withdrawal_over",
  "withdrawal_day",
  "passkey_alone",
  "passkey_missing",
  "passkey_refused",
  "password_leaked",
  "password_short",
  "password_used",
  "password_wrong",
  "pay_method_removal_closed",
  "ways_apart",
  "terms_not_accepted",
  "terms_changed",
  "way_not_offered",
  "payment_by_processor",
  "payment_handed_over",
  "payment_currency_wrong",
  "payment_declined",
  "payment_in_future",
  "payment_refunded",
  "payment_without_reference",
  "payment_under_way",
  "transfer_not_awaited",
  "charge_not_movable",
  "charge_not_automatic",
  "objections_off",
  "invoice_objected",
  "iban_wrong",
  "payment_unknown",
  "payment_worth_unknown",
  "commission_worthless",
  "payout_below_minimum",
  "payout_exceeds_commission",
  "payout_to_bank_disabled",
  "payout_without_account",
  "payout_not_waiting",
  "credit_not_paid_out",
  "credit_not_there",
  "ssh_not_offered",
  "ssh_key_known",
  "ssh_key_name_taken",
  "license_unbound",
  "license_moves_used",
  "transfers_not_sepa",
  "creditor_id_wrong",
  "debit_day_closed",
  "debits_nothing_due",
  "debit_file_handed_in",
  "debit_over",
  "note_not_yours",
  "permission_not_yours",
  "customer_keys_off",
  "permission_lost",
  "planner_signed_out",
  "copies_not_yours",
  "copies_beyond_website",
  "permission_beyond_website",
  "limits_not_yours",
  "rights_of_oneself",
  "website_unknown",
  "plugin_refused",
  /** A plugin has not done what somebody wanted of it, and says why. */
  "deed_declined",
  "price_change_begun",
  "price_change_empty",
  "price_change_outdated",
  "price_notice_again",
  "price_notice_short",
  "price_changed",
  "decision_failed",
  /** The law there asks of software for invoices what wsctl does not have, so no company there can use it. */
  "company_country_refused",
  /** The operator does not sell to private customers there. */
  "country_not_served",
  "price_not_held",
  "price_guaranteed",
  "password_not_held",
  "project_customer_linked",
  "project_other_customer",
  "project_without_tasks",
  "task_unseen",
  "task_waiting",
  "task_answered",
  "project_without_customer",
  "project_not_hourly",
  "costs_of_billing",
  "project_without_price",
  "fee_closed",
  "end_before_begin",
  "issue_hits_nobody",
  "issue_compensated",
  "agreed_limit",
  "in_progress",
  "ticket_without_customer",
  "projects_disabled",
  "product_not_available",
  "bundle_not_offered",
  "bundle_incomplete",
  "promotion_not_valid",
  "promotion_not_begun",
  "promotion_over",
  "promotion_once",
  "promotion_new_customers",
  "promotion_present_customers",
  "promotion_other_customers",
  "promotion_other_domains",
  "promotion_other_cycle",
  "promotion_other_products",
  "promotion_in_bundle",
  "promotion_for_changes",
  "promotion_for_orders",
  "promotion_other_change",
  "promotion_nothing_due",
  "promotion_minimum",
  "promotion_needs_product",
  "renewal_not_offered",
  "quantity_not_offered",
  "quote_accepted",
  "quote_asked",
  "quote_changed",
  "quote_currency",
  "quote_discussed",
  "quote_expired",
  "quote_not_open",
  "quote_not_sent",
  "quote_of_change",
  "quote_of_order",
  "quote_open",
  "quote_outdated",
  "reference_missing",
  "registrant_required",
  "email_domain_refused",
  "profile_incomplete",
  "profile_locked",
  "picture_too_large",
  "picture_unreadable",
  "picture_unsafe",
  "picture_used",
  "registration_closed",
  "registration_with_order",
  "reset_closed",
  "second_step_demanded",
  "secret_lost",
  "second_step_missing",
  "second_step_first",
  "recovery_codes_expired",
  "last_way_in",
  "service_not_active",
  "service_not_in_state",
  "services_not_late",
  "server_full",
  "network_blocked",
  "sign_in_elsewhere",
  "sign_in_expired",
  "not_let_in",
  "staff_networks_without_own",
  "shares_exceed_money",
  "statement_currency_unknown",
  "statement_unreadable",
  "look_unreadable",
  "template_unreadable",
  "theme_missing",
  "template_variable_unknown",
  "field_answer",
  "field_kind_kept",
  "field_pattern_unreadable",
  "field_unknown",
  "field_not_settable",
  "field_setting_department",
  "field_setting_kept",
  "placeholder_unknown",
  "ticket_changed",
  "answer_sent",
  "view_for_others",
  "not_for_assignee",
  "ticket_without_message",
  "ticket_closed_by_staff",
  "template_list_alone",
  "template_list_in_list",
  "mail_for_one_person",
  "mail_without_reader",
  "mail_incomplete",
  "trial_unknown",
  "time_free",
  "time_in_future",
  "time_running",
  "termination_before_suspension",
  "exemption_unexplained",
  "tax_id_of_another_country",
  "totp_wrong",
  "upgrade_changes_nothing",
  "plan_too_small",
  "einvoice_buyer_address",
  "einvoice_buyer_peppol",
  "einvoice_buyer_reference",
  "einvoice_buyer_register",
  "einvoice_currency",
  "einvoice_no_access_point",
  "einvoice_payment",
  "einvoice_qualified_number",
  "einvoice_second_tax",
  "einvoice_seller_address",
  "einvoice_seller_contact",
  "einvoice_seller_identity",
  "einvoice_seller_peppol",
  "einvoice_seller_register",
  "einvoice_seller_tax_id",
  "einvoice_tax_mismatch",
  "einvoice_untaxed_category",
  "einvoice_untaxed_mixed",
  "einvoice_untaxed_variant",
  "einvoice_undelivered",
  "einvoice_variant_unsupported",
  "document_held",
  "document_cleared",
  "document_awaits_invoice",
  "national_currency_unknown",
  "upgrade_not_offered",
  "upgrade_paid_ahead",
  "usage_price_missing",
  "work_not_fitting",
  "work_of_others",
  "zone_changed",
  "too_many_asked",
  "asked_lately",
  "zone_hindered",
  "task_not_skippable",
  "task_without_rule",
]);

export const Rule = Schema.Literals([...StoredRule.literals, ...ProgramRule.literals]);
export type Rule = typeof Rule.Type;

/** What everyone is told who asked for something that was not done. */
const spoken = {
  /** What happened, in the language of whoever reads the answer. It is there for people, and programs go by the other fields. */
  message: Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(""))),
};

/** Why something is not possible. */
export const Reason = Schema.Struct({
  rule: Rule,
  /** What an outside system said, if it was the one that refused, or the name that is wrong. */
  detail: Schema.optionalKey(Schema.String),
  /** What staff call that system, if it is known which one it was. */
  system: Schema.optionalKey(Schema.String),
  /** The names that are known there, if what was sent has another one. */
  known: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The country in which the company cannot be, if that is why. */
  country: Schema.optionalKey(CountryCode),
});
export type Reason = typeof Reason.Type;

/** What a refusal says of why, apart from where it was given. */
export const reasonOf = (refused: Reason): Reason => Struct.pick(refused, Struct.keys(Reason.fields));

/** The operation breaks a rule; nothing was changed. */
export class Refused extends Schema.TaggedError<Refused, { readonly brand: unique symbol }>()(
  "Refused",
  {
    ...Reason.fields,
    /** The path to the part of what was sent that it is about, such as `products.1`, if there are several. */
    part: Schema.optionalKey(Schema.String),
    /** What is wrong with each part, by the path to it, where only the server knows what may stand there. */
    problems: Schema.optionalKey(Schema.Record(Schema.String, Problem)),
    /** How often it can be tried again, if that is counted. */
    triesLeft: Schema.optionalKey(Schema.Int),
    ...spoken,
  },
  { httpApiStatus: 409 },
) {
  override readonly [ErrorReporter.ignore] = true;
}
export const isRefused = Schema.is(Refused);

/** The key of a call came with another one before. */
export class Reused extends Schema.TaggedError<Reused, { readonly brand: unique symbol }>()("Reused", spoken, {
  httpApiStatus: 422,
}) {
  override readonly [ErrorReporter.ignore] = true;
}

/** Somebody has changed what a call is about since whoever calls has read it. */
export class Outdated extends Schema.TaggedError<Outdated, { readonly brand: unique symbol }>()("Outdated", spoken, {
  httpApiStatus: 412,
}) {
  override readonly [ErrorReporter.ignore] = true;
}

/** What was asked for does not exist or belongs to someone else. Nobody can tell the two apart. */
export class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "NotFound",
  {
    /** The part of what was sent that names it, such as `to`, unless it is what the address of the call names. */
    part: Schema.optionalKey(Schema.String),
    ...spoken,
  },
  { httpApiStatus: 404 },
) {
  override readonly [ErrorReporter.ignore] = true;
}

/** Why wsctl does not know who calls. */
export const Stranger = Schema.Literals([
  /** There is neither a session nor a key, or none that wsctl knows any more. */
  "unknown",
  /** What was sent as a key is none of wsctl, or was not copied as a whole. */
  "malformed",
  /** The key was made for a time that is over. */
  "expired",
  /** The call takes somebody who is signed in, and no program. */
  "not_for_keys",
  /** The key of an administrator is for calls that begin with `/api/staff`, and that of a customer for all others. */
  "other_side",
  /** The operator allows no keys of customers, or not any more. */
  "customer_keys_off",
]);
export type Stranger = typeof Stranger.Type;

/** Nobody is signed in, or not any more. */
export class Unauthorized extends Schema.TaggedError<Unauthorized, { readonly brand: unique symbol }>()(
  "Unauthorized",
  { why: Stranger.pipe(Schema.withConstructorDefault(Effect.succeed("unknown" as const))), ...spoken },
  { httpApiStatus: 401 },
) {
  override readonly [ErrorReporter.ignore] = true;
}

/** A person has to show that they are one first, with the puzzle that comes along. */
export class Unproven extends Schema.TaggedError<Unproven, { readonly brand: unique symbol }>()(
  "Unproven",
  { puzzle: Puzzle, ...spoken },
  { httpApiStatus: 428 },
) {
  override readonly [ErrorReporter.ignore] = true;
}

/** Whoever is signed in has to show again that it is them before they do this. Then the same call goes through. */
export class Unconfirmed extends Schema.TaggedError<Unconfirmed, { readonly brand: unique symbol }>()(
  "Unconfirmed",
  spoken,
  { httpApiStatus: 403 },
) {
  override readonly [ErrorReporter.ignore] = true;
}

/** What keeps someone from doing something. */
export const Obstacle = Schema.Literals([
  /** Their role, or what they were given in the account, does not include it. */
  "permission",
  /** It is for the owner of the account. */
  "owner",
  /** It is for a person: neither for a program, nor for staff in the place of a customer. */
  "in_person",
  /** They have to set up a second step before anything else. */
  "second_step",
  /** They have to come from the service of the company before anything else. */
  "service",
  /** The key does not work in the network that the call comes from. */
  "network",
  /** The key may only look, and this changes something. */
  "read_only",
  /** Staff are in the account of a customer only to look, and this changes something. */
  "looks_only",
  /** They look at everything as another role would, and this changes something. */
  "looks_as_role",
  /** Nobody in the network that the call comes from gets an answer. */
  "blocked",
  /** The page of another site had the browser send it. */
  "other_site",
]);
export type Obstacle = typeof Obstacle.Type;

/** Whoever is signed in may not do this. */
export class Forbidden extends Schema.TaggedError<Forbidden, { readonly brand: unique symbol }>()(
  "Forbidden",
  {
    why: Obstacle,
    /** The permissions of which one is enough. There are none if none would help. */
    needs: Schema.Array(Schema.String).pipe(Schema.withConstructorDefault(Effect.succeed([]))),
    ...spoken,
  },
  { httpApiStatus: 403 },
) {
  override readonly [ErrorReporter.ignore] = true;
}

/** The name of the limit for wrong passwords. The other ways to sign in stay open when it is reached. */
export const passwordPolicy = "password";

/** It was tried too often. Nothing was done, and the same call goes through later. */
export class TooMany extends Schema.TaggedError<TooMany, { readonly brand: unique symbol }>()(
  "TooMany",
  {
    /** The name of the limit. */
    policy: Schema.String,
    /** How many tries there are in how many seconds. */
    limit: Schema.Int,
    seconds: Schema.Int,
    /** When there is another one. */
    until: Schema.DateTimeUtc,
    ...spoken,
  },
  { httpApiStatus: 429 },
) {
  override readonly [ErrorReporter.ignore] = true;
}

/** Everything that wsctl answers instead of doing what was asked. */
export const Denial = Schema.Union([
  Refused,
  Reused,
  Outdated,
  NotFound,
  Unauthorized,
  Unproven,
  Unconfirmed,
  Forbidden,
  TooMany,
]);
export type Denial = typeof Denial.Type;
