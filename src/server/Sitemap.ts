/** The pages that everyone can read, for search engines. */
import { Array, type DateTime, Effect } from "effect";

import { CustomerRoute } from "#customer/routes";

import * as Announcements from "./Announcements.ts";
import * as Content from "./Content.ts";
import { Database } from "./database/Database.ts";
import * as Extensions from "./Extensions.ts";
import { Office } from "./Operation.ts";
import * as OwnPages from "./OwnPages.ts";

interface Place {
  readonly path: string;
  readonly changedAt?: DateTime.Utc;
}

/** A map may not have more. */
const most = 50_000;

export const places = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const groups = yield* read.query.productGroups.findMany({
    columns: { slug: true },
    where: { hidden: false },
    orderBy: { position: "asc", id: "asc" },
    with: {
      products: {
        columns: { slug: true },
        where: { status: "listed" },
        orderBy: { position: "asc", id: "asc" },
      },
    },
  });
  const sellsDomains = yield* Extensions.areSold;
  const { articles, files, sections } = yield* Content.readable;
  const announcements = yield* Announcements.listed;
  const ownPages = yield* OwnPages.listed;
  const always = [
    CustomerRoute.Home,
    CustomerRoute.Store,
    CustomerRoute.Help,
    CustomerRoute.News,
    CustomerRoute.Status,
  ];
  const all: ReadonlyArray<Place> = [
    ...Array.map(always, ({ href }): Place => ({ path: href() })),
    ...(sellsDomains ? [{ path: CustomerRoute.DomainSearch.href() }] : []),
    ...(settings.registration ? [{ path: CustomerRoute.Register.href() }] : []),
    ...Array.flatMap(groups, ({ products, slug: group }) => [
      { path: CustomerRoute.ProductGroup.href({ params: { group } }) },
      ...Array.flatMap(products, ({ slug }) =>
        slug === null ? [] : [{ path: CustomerRoute.Product.href({ params: { group, product: slug } }) }],
      ),
    ]),
    ...Array.map(ownPages, ({ publishedAt, slug }) => ({
      path: CustomerRoute.OwnPage.href({ params: { slug } }),
      changedAt: publishedAt,
    })),
    ...Array.map(sections, (id) => ({ path: CustomerRoute.HelpCategory.href({ params: { id } }) })),
    ...Array.map(files, (id) => ({ path: CustomerRoute.Download.href({ params: { id } }) })),
    ...Array.map(articles, ({ slug, updatedAt }) => ({
      path: CustomerRoute.Article.href({ params: { slug } }),
      changedAt: updatedAt,
    })),
    ...Array.map(announcements, ({ id, publishedAt }) => ({
      path: CustomerRoute.Announcement.href({ params: { id } }),
      changedAt: publishedAt,
    })),
  ];
  return Array.take(all, most);
});
