/**
 * What the texts of a language are made with. Those of pages run in browsers as
 * well as on the server, so their files import this module and each other, and
 * nothing else.
 *
 * **Example** (Spanish has three forms of a word with a number)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { pluralsOf } from "@nmnmcc/wsctl/plugin/catalog"
 *
 * const plural = pluralsOf<"one" | "many" | "other">("es")
 * const days = { one: "día", many: "de días", other: "días" }
 *
 * deepStrictEqual(plural({ value: 1, text: "1" }, days), "día")
 * deepStrictEqual(plural({ value: 1_000_000, text: "1.000.000" }, days), "de días")
 * ```
 *
 * @since 0.1.0
 */
import { CreditReason } from "#domain/Credit";
import type { Messages } from "#localization/Messages";

export type { KeyReplaced, TicketChange } from "#domain/Activity";
export type { DailyTask } from "#domain/DailyWork";
export { endonymOf } from "#domain/Language";
export type { Taken } from "#domain/Payments";
export type { Shape } from "#domain/Problem";
export type { SignUp } from "#domain/Sessions";
export type { ContactPermission, ServerCheck, SignInNotice, SignInWay } from "#domain/Vocabulary";
export { outlineOf } from "#domain/Zone";
export type { CustomerTexts } from "#localization/catalogs/en/customer/index";
export type { RegistryFieldWords } from "#localization/catalogs/en/registryFields";
export type { StaffTexts } from "#localization/catalogs/en/staff/index";
export { sidesOf } from "#localization/Cells";
export { firstWay } from "#localization/FirstWays";
export type { Format } from "#localization/Format";
export { listed } from "#localization/Listed";
export type { Messages, SharedMessages } from "#localization/Messages";
export { type Count, type FormsOf, pluralsOf } from "#localization/Plural";

/**
 * What is said of why an account got or used credit.
 *
 * @since 0.1.0
 */
export const creditSaid = (reason: CreditReason, words: ReturnType<Messages["credit"]>): string =>
  CreditReason.match(reason, words);
