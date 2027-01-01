/** What a promotion takes off, for what and how long, as its list and its page say it. */
import { Array } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import { type Mood, Status } from "#components/Show";
import type { Wording } from "#components/Words";
import {
  type DomainsInPromotion,
  type PromotionEntry,
  type PromotionStanding,
  PromotionSubject,
} from "#domain/Promotions";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";

export class ListPromotions extends UiHttpApi.QueryService<ListPromotions>()("staff/ListPromotions", {
  ...queries,
  group: "catalog",
  endpoint: "promotions",
}) {}

type Catalog = StaffTexts["catalog"];

/** The days on which it can be used. */
export const periodOf = (
  { format: { day } }: Wording,
  { promotions }: Catalog,
  { endsOn, startsOn }: Pick<PromotionEntry, "endsOn" | "startsOn">,
): string =>
  startsOn === null
    ? endsOn === null
      ? promotions.always
      : promotions.until(day(endsOn))
    : endsOn === null
      ? promotions.from(day(startsOn))
      : promotions.between(day(startsOn), day(endsOn));

/** How many payments of a service are lowered. Nothing where that goes without saying, as there is only one. */
export const lastingOf = (
  { format: { count } }: Wording,
  { promotions }: Catalog,
  { discount, recurring, renewals, subject }: Pick<PromotionEntry, "discount" | "recurring" | "renewals" | "subject">,
): string | null =>
  subject._tag !== "Products" || discount._tag === "FreeSetup"
    ? null
    : recurring && renewals === null
      ? promotions.everyPayment
      : promotions.payments(count(recurring ? (renewals ?? 0) + 1 : 1));

/** The domains that it is for, in few words. */
export const domainsOf = (
  { format }: Wording,
  { extensions: texts, promotions }: Catalog,
  { extensions, kinds, years }: DomainsInPromotion,
): string =>
  Array.join(
    [
      Array.isReadonlyArrayNonEmpty(extensions)
        ? format.list(Array.map(extensions, format.host))
        : promotions.allDomains,
      ...(Array.isReadonlyArrayNonEmpty(kinds) ? [format.list(Array.map(kinds, (kind) => texts[kind]))] : []),
      ...Array.map(years, (count) => texts.years(format.count(count))),
    ],
    " · ",
  );

/** What it is for, whose products are named already. */
export const subjectOf = (
  words: Wording,
  catalog: Catalog,
  subject: PromotionEntry["subject"],
  products: ReadonlyArray<string>,
): string => {
  const own = catalog.promotions;
  const isForAll = Array.isReadonlyArrayEmpty(products);
  return PromotionSubject.match(subject, {
    Products: () => (isForAll ? own.allProducts : words.format.list(products)),
    Changes: () => (isForAll ? own.allChanges : own.changesTo(words.format.list(products))),
    Domains: (domains) => domainsOf(words, catalog, domains),
  });
};

const moods = {
  running: "good",
  planned: "warn",
  over: "quiet",
  used_up: "quiet",
  stopped: "quiet",
} as const satisfies Record<PromotionStanding, Mood>;

export const PromotionState = <M>(h: Html.H<M>, { promotions }: Catalog, standing: PromotionStanding) =>
  Status(h, moods[standing], promotions.standing[standing]);
