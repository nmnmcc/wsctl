/**
 * What somebody sells, and what staff have written for many, as it comes with an import. It is written before anything else is judged, so that what customers
 * have finds it as if it had been here already. If the import ends without being done, all of it is taken back.
 */
import { Array, Effect } from "effect";

import * as Currencies from "../Currencies.ts";
import { type Before, catalog } from "./Ground.ts";
import { inquiries } from "./Inquiries.ts";
import { extensions, names } from "./Names.ts";
import { promotions } from "./Offers.ts";
import type { Tables } from "./Reading.ts";
import { announcements, replies } from "./Texts.ts";
import { options, products, type Shop } from "./Wares.ts";

export const bring = Effect.fn("Catalogue.bring")(function* (files: Tables, before: Before) {
  const named = yield* names(yield* catalog, files);
  const shop: Shop = { before, same: new Map(), catalog: yield* catalog, own: yield* Currencies.standard };
  const goods = yield* products(shop, files);
  const chosen = yield* options(shop, files, goods);
  const asked = yield* inquiries(shop, files, goods);
  const extended = yield* extensions(shop.catalog, files);
  const offered = yield* promotions(shop, files, goods);
  const answered = yield* replies(files);
  const told = yield* announcements(files, before);
  return {
    entries: [
      ...named,
      ...goods.entries,
      ...chosen.entries,
      ...asked.entries,
      ...extended,
      ...offered,
      ...answered,
      ...told.entries,
    ],
    /** What to remember of what has an ID there. */
    origins: [
      ...Array.map(goods.origins, (origin) => ({ kind: "products" as const, ...origin })),
      ...Array.map(chosen.origins, (origin) => ({ kind: "options" as const, ...origin })),
      ...Array.map(asked.origins, (origin) => ({ kind: "fields" as const, ...origin })),
      ...Array.map(told.origins, (origin) => ({ kind: "announcements" as const, ...origin })),
    ],
    goods,
    chosen,
    asked,
  };
});

/** What came of it, by what the files call it. */
export interface Brought extends Effect.Success<ReturnType<typeof bring>> {}
