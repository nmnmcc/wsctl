/**
 * The texts of the pages in the browser, which loads those of the one language that it shows. Those of wsctl are among
 * its scripts, and those of a plugin are where the page says.
 */
import { Effect } from "effect";

import { type CatalogPlace, isOwn, type OwnLanguage } from "#domain/Language";
import { addressIn, type Reading, type SiteView } from "#domain/Site";
import { filledFrom } from "#localization/Filling";

type Catalogs<Catalog> = Readonly<Record<OwnLanguage, () => Promise<Catalog>>>;

/**
 * Loads the module of a language that a plugin brings. What it lacks, as it was made for an earlier wsctl, is said in
 * English.
 */
export const broughtCatalog = <Catalog extends object>(
  own: Catalogs<Catalog>,
  address: string,
  isWhole: boolean,
): Effect.Effect<Catalog> =>
  Effect.gen(function* () {
    const brought = yield* Effect.promise((): Promise<Catalog> => import(/* @vite-ignore */ address));
    return isWhole ? brought : filledFrom(yield* Effect.promise(own.en), brought);
  });

/** Loads the texts of a page. */
export const catalogOf = <Catalog extends object>(
  own: Catalogs<Catalog>,
  {
    catalog,
    reading: { language },
    site,
  }: { readonly site: SiteView; readonly reading: Reading; readonly catalog: CatalogPlace | null },
): Effect.Effect<Catalog> =>
  isOwn(language) || catalog === null
    ? Effect.promise(own[isOwn(language) ? language : "en"])
    : broughtCatalog(own, addressIn(site, catalog.path), catalog.isWhole);
