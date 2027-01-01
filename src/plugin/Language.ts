import { Schema } from "effect";

import { letters } from "#localization/catalogs/en/letters";
/**
 * Languages: what wsctl says in one that it does not have itself. A language
 * is made with `make`, its texts with `@nmnmcc/wsctl/plugin/catalog`, and those
 * of emails with `draftsOf` as well.
 *
 * @since 0.1.0
 */
import { completed } from "#localization/Filling";
import * as Letters from "#localization/Letters";

import type { CustomerTexts, Messages, RegistryFieldWords, StaffTexts } from "./Catalog.ts";
import type { LanguageKind, LanguagePages } from "./Kinds.ts";

export { alike, type LetterWords } from "#localization/Letters";

/**
 * The drafts of all emails, from the words that they are put together from.
 * What is missing among these, as wsctl has got new emails since, is in
 * English.
 *
 * @since 0.1.0
 */
export const draftsOf = (words: Letters.LetterWords): ReturnType<typeof Letters.draftsOf> =>
  Letters.draftsOf(completed(letters, words).catalog);

/**
 * Makes a language. A plugin provides it under its name in small letters, such
 * as `es`, `pt-pt` or `sr-latn`.
 *
 * `messages` are what emails, documents and answers of the API say, and
 * `registryFields` what registries ask for with some domains. `customer` are the texts of the pages for customers, and `staff` those of the pages for
 * staff. Without these, administrators cannot choose the language for
 * themselves. Each has the shape of the English ones, so that whatever is
 * missing does not compile. What a later version of wsctl says besides is in
 * English until the plugin has it.
 *
 * `folder` is the one with all these texts, by its path below the folder of
 * the plugin. Browsers load the texts of the pages from there:
 * `customer/index.ts` in it has `customer`, and `staff/index.ts` has `staff`.
 *
 * **Example** (How a plugin brings Spanish)
 *
 * ```ts skip-type-checking
 * import { Language, Plugin } from "@nmnmcc/wsctl/plugin"
 *
 * import * as customer from "./catalog/customer/index.ts"
 * import { messages } from "./catalog/index.ts"
 * import { registryFields } from "./catalog/registryFields.ts"
 *
 * export default Plugin.make({
 *   name: "spanish",
 *   texts: { en: { about: "Spanish for customers.", languages: { es: { label: "Spanish", about: "Spanish as it is understood everywhere" } } } },
 *   provides: { languages: { es: Language.make({ messages, registryFields, customer, folder: "src/catalog" }) } }
 * })
 * ```
 *
 * @since 0.1.0
 */
export const make = ({
  staff,
  ...language
}: {
  readonly messages: Messages;
  readonly registryFields: RegistryFieldWords;
  readonly customer: LanguagePages<CustomerTexts>;
  readonly staff?: LanguagePages<StaffTexts>;
  readonly folder: string;
}): LanguageKind => ({ ...language, staff: staff ?? null, settings: Schema.Struct({}) });
