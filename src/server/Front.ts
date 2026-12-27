/**
 * The first page for visitors, and what stands around the pages for customers, in the language of whoever reads them.
 */
import { Array, Effect } from "effect";

import type { CalendarDate } from "#domain/CalendarDate";
import { type FrameView, type MenuEntry, newsAtStart, type StartContents, type StartView } from "#domain/Front";
import type { Language } from "#domain/Language";
import { nameOfNetwork } from "#domain/Networks";
import type { Settings } from "#domain/Settings";
import { pageAt, type SiteView } from "#domain/Site";
import { find, type Found, type InEach, type Translated } from "#domain/Translated";

import * as Announcements from "./Announcements.ts";
import { iconOf } from "./look/Networks.ts";
import { Office } from "./Operation.ts";
import { Site } from "./Site.ts";
import * as Store from "./Store.ts";

/** Texts of the operator: those that have to be there, and those that may be missing. */
const reading = (language: Language, settings: Settings) => {
  const possibly = (text: Translated): Found | null => find(text, [language, settings.language]) ?? null;
  return { possibly, surely: (text: Translated): Found => possibly(text) ?? { text: "", language } };
};

/** Where the pages here are. */
type At = Pick<SiteView, "url">;

/** What stands around every page on a day. */
export const frameOf = (settings: Settings, language: Language, today: CalendarDate, at: At): FrameView => {
  const { possibly, surely } = reading(language, settings);
  const { frameParts: shows, pageHeaderUntil: until } = settings;
  const linked = ({ label, url }: { readonly label: Translated; readonly url: string }) => ({
    label: surely(label),
    url: pageAt(at, url),
  });
  const placed = (pages: InEach<string>): string | null => {
    const found = find(pages, [language, settings.language]);
    return found === undefined ? null : pageAt(at, found.text);
  };
  return {
    menu: shows.menu
      ? Array.map(settings.menu, (entry: MenuEntry) =>
          entry._tag === "Page" ? entry : { _tag: entry._tag, ...linked(entry) },
        )
      : [],
    header: shows.header && (until === null || today <= until) ? possibly(settings.pageHeader) : null,
    footer: shows.footer ? possibly(settings.pageFooter) : null,
    links: shows.links ? Array.map(settings.footerLinks, linked) : [],
    accounts: shows.accounts
      ? Array.map(settings.socialAccounts, ({ network, url }) => ({
          name: nameOfNetwork(network),
          url: url.href,
          icon: iconOf(network),
        }))
      : [],
    termsUrl: placed(settings.termsPage),
    privacyUrl: placed(settings.privacyPage),
  };
};

/** What the operator has written for the first page. */
export const start = Effect.fn("Front.start")(function* (language: Language) {
  const { settings } = yield* Office;
  const { url: home } = yield* Site;
  const { possibly, surely } = reading(language, settings);
  return {
    headline: possibly(settings.startHeadline),
    text: possibly(settings.startText),
    parts: Array.flatMap(settings.startParts, ({ isShown, part }) => (isShown ? [part] : [])),
    panels: Array.map(settings.startPanels, ({ text, title, url }) => ({
      title: surely(title),
      text: possibly(text),
      url: url === null ? null : pageAt({ url: home.href }, url),
    })),
  } satisfies StartView;
});

/** How much there is on the first page of what is written elsewhere, for whoever is not signed in. */
export const contents = Effect.gen(function* () {
  const { settings } = yield* Office;
  const { language } = settings;
  const { extensions } = yield* Store.extensions({ customerId: null, language });
  const { groups } = yield* Store.front({ customerId: null, language });
  const { entries } = yield* Announcements.shown({ customer: null, language }, { place: "home" });
  return {
    domains: extensions.length,
    products: groups.length,
    news: Math.min(entries.length, newsAtStart),
  } satisfies StartContents;
});
