/** The terms of service of the operator, and what is kept of who has accepted which of them. */
import type { RelationsFilter } from "drizzle-orm";
import { Array, Effect, Option } from "effect";

import { CustomerRoute } from "#customer/routes";
import type { CustomerId, OrderId, QuoteId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { Settings } from "#domain/Settings";
import { pageAt, type SiteView } from "#domain/Site";
import type { AcceptedTerms, RulesView, TermsMark } from "#domain/TermsOfService";
import { find, type InEach, languagesOf } from "#domain/Translated";

import { Actor } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import type { relations } from "./database/relations.ts";
import { acceptances } from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import { Office } from "./Operation.ts";
import * as OwnPages from "./OwnPages.ts";
import { Site } from "./Site.ts";

type At = Pick<SiteView, "url">;

/** The rules for a reader: the pages of the operator here that have them, or else the addresses in the settings. */
export const rulesFor = (
  settings: Settings,
  language: Language,
  at: At,
  { privacy, terms }: Pick<OwnPages.Linked, "privacy" | "terms">,
): RulesView => {
  const placed = (pages: InEach<string>) => {
    const found = find(pages, [language, settings.language]);
    return found === undefined ? null : { url: pageAt(at, found.text), language: found.language };
  };
  const elsewhere = placed(settings.termsPage);
  return {
    terms:
      terms !== null
        ? { url: pageAt(at, terms.path), version: terms.version, language: terms.label.language }
        : elsewhere === null
          ? null
          : { ...elsewhere, version: elsewhere.url },
    privacyUrl: privacy === null ? (placed(settings.privacyPage)?.url ?? null) : pageAt(at, privacy.path),
  };
};

/** The rules for somebody who reads them in a language. */
export const rules = Effect.fn("TermsOfService.rules")(function* (language: Language) {
  const { settings } = yield* Office;
  const { url } = yield* Site;
  return rulesFor(settings, language, { url: url.href }, yield* OwnPages.linked({ language, customer: null }));
});

/** A version of the page with the terms, or where else they are, in the language of then. */
type Accepted = Pick<typeof acceptances.$inferInsert, "language" | "pageVersionId" | "url">;

/** With what terms were accepted, or nothing if somebody has become a customer. */
type Occasion = Partial<Pick<typeof acceptances.$inferInsert, "orderId" | "quoteId">>;

/**
 * Notes that a customer accepts the terms that they have read. It is refused if they have read none, or if there are
 * others by now. Nobody has to where the operator has none, and staff accept nothing for a customer.
 */
export const accept = Effect.fn("TermsOfService.accept")(function* (
  customerId: CustomerId,
  told: TermsMark | undefined,
  occasion: Occasion = {},
) {
  const actor = yield* Actor;
  if (actor._tag !== "User" && actor._tag !== "Guest") return undefined;
  const writer = yield* Writer;
  const { now: acceptedAt, settings } = yield* Office;
  const { url: home } = yield* Site;
  const language = told?.language ?? settings.language;
  const { terms } = yield* OwnPages.linked({ language, customer: null });
  const places = Array.map(languagesOf(settings.termsPage), (each) => ({
    language: each,
    url: pageAt({ url: home.href }, settings.termsPage[each] ?? ""),
  }));
  if (terms === null && Array.isReadonlyArrayEmpty(places)) return undefined;
  if (told === undefined) return yield* refuse("terms_not_accepted");
  const current: ReadonlyArray<Accepted> =
    terms === null ? places : [{ pageVersionId: terms.version, language: terms.label.language }];
  const read = Array.findFirst(current, ({ pageVersionId, url }) => (pageVersionId ?? url) === told.version);
  if (Option.isNone(read)) return yield* refuse("terms_changed");
  yield* writer.insert(acceptances).values({
    ...read.value,
    ...occasion,
    customerId,
    userId: actor._tag === "User" ? actor.id : null,
    acceptedAt,
  });
  return undefined;
});

/** The last of some terms that were accepted, and where they can be read. */
const lastOf = Effect.fnUntraced(function* (where: RelationsFilter<typeof relations.acceptances, typeof relations>) {
  const { read } = yield* Database;
  const { url: home } = yield* Site;
  const found = yield* read.query.acceptances.findFirst({
    columns: { acceptedAt: true, language: true, url: true },
    with: {
      version: { columns: { number: true, publishedAt: true }, with: { page: { columns: { slug: true } } } },
    },
    where,
    orderBy: { acceptedAt: "desc" },
  });
  if (found === undefined) return null;
  const { acceptedAt, language, url, version } = found;
  const page =
    version === null
      ? null
      : CustomerRoute.OwnPage.href({
          params: { slug: version.page.slug },
          search: { version: version.number, in: language },
        });
  return {
    acceptedAt,
    language,
    url: pageAt({ url: home.href }, page ?? url ?? ""),
    publishedAt: version?.publishedAt ?? null,
  } satisfies AcceptedTerms;
});

/** What was accepted with an order, or with the quote of which it came. */
export const withOrder = (id: OrderId) => {
  const forIt = { orders: { id } };
  return lastOf({ OR: [{ orderId: id }, { quote: { OR: [{ invoice: forIt }, { depositInvoice: forIt }] } }] });
};

export const withQuote = (id: QuoteId) => lastOf({ quoteId: id });

/** What a customer has accepted last, with whatever that was. */
export const byCustomer = (id: CustomerId) => lastOf({ customerId: id });
