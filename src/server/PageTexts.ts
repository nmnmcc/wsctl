/**
 * The texts of the pages in a language, as the server needs them to draw pages and files. A browser loads those of the
 * one language that it shows.
 */
import { Effect } from "effect";

import * as CustomerTexts from "#customer/Texts";
import { isOwn, type Language, type OwnLanguage } from "#domain/Language";
import * as StaffTexts from "#staff/Texts";

import { type BroughtCatalog, BroughtCatalogs, type PagesCatalog } from "./Wording.ts";

/** The texts, with the language that they are in. */
interface PageTexts<Texts> extends PagesCatalog<Texts> {
  readonly language: Language;
}

/**
 * The texts of a side in a language, or in that of the company where they are not there: its plugin may be gone, or
 * bring nothing for staff.
 */
const textsOf = <Texts>(
  own: Readonly<Record<OwnLanguage, () => Promise<PagesCatalog<Texts>>>>,
  broughtBy: (catalog: BroughtCatalog) => PagesCatalog<Texts> | null,
) => {
  const ofWsctl = (language: OwnLanguage) =>
    Effect.map(Effect.promise(own[language]), (catalog): PageTexts<Texts> => ({ language, ...catalog }));
  return Effect.fnUntraced(function* (language: Language, house: Language) {
    if (isOwn(language)) return yield* ofWsctl(language);
    const brought = yield* Effect.flatten(BroughtCatalogs);
    const catalogIn = (one: Language): PageTexts<Texts> | null => {
      const catalog = brought.get(one);
      const pages = catalog === undefined ? null : broughtBy(catalog);
      return pages === null ? null : { language: one, ...pages };
    };
    return catalogIn(language) ?? (isOwn(house) ? yield* ofWsctl(house) : (catalogIn(house) ?? (yield* ofWsctl("en"))));
  });
};

export const forCustomers = textsOf(CustomerTexts.load, ({ customer }) => customer);
export const forStaff = textsOf(StaffTexts.load, ({ staff }) => staff);
