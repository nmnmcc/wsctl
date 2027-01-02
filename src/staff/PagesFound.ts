/** The pages that staff find by a few letters: by their names, by what else they are looked for, and by what is set there. */
import { Array, Order, pipe, String, Struct } from "effect";
import type { Component } from "effect/ui";

import type { IconName } from "#components/Icon";
import { pagesIn } from "#components/PluginPages";
import type { Wording } from "#components/Words";
import { TimelineKind } from "#domain/Logs";
import { TemplateName } from "#domain/Templates";
import { normalized } from "#domain/Unicode";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import * as Navigation from "./Navigation.ts";
import { reportsFor } from "./pages/reports/Listed.ts";
import { describedIn } from "./Reports.ts";
import { StaffRoute } from "./routes.ts";
import { contentsAt } from "./SetupPlaces.ts";
import type { Visit } from "./Visit.ts";

export interface PageFound {
  readonly href: string;
  readonly icon: IconName;
  readonly name: string;
  /** Where it is, and what of its contents was looked for. */
  readonly about: string;
}

/** What is compared in names of pages: neither capitals nor accents count. */
const plain = (text: string) => pipe(normalized("NFKD")(text), String.replace(/\p{M}/gu, ""), String.toLowerCase);

/** Whether a text has every word that someone has typed. */
export const has = (search: string) => {
  const words = Array.filter(String.split(/\s+/)(plain(search)), String.isNonEmpty);
  return (text: string) => {
    const whole = plain(text);
    return Array.every(words, (word) => String.includes(word)(whole));
  };
};

interface Known extends PageFound {
  /** Other words for it, by which people look for it. */
  readonly topics: string;
  /** What is set there. */
  readonly contents: ReadonlyArray<string>;
}

/** Who looks for them. */
interface Seeing extends Pick<Component.Shared.Value<typeof Visit>, "may" | "sees" | "site"> {
  readonly session: Navigation.Session | null;
}

/** A page that has only a name. */
const other = (href: string, icon: IconName, name: string, about: string): Known => ({
  href,
  icon,
  name,
  about,
  topics: "",
  contents: [],
});

/** Every page with a place of its own that somebody gets to. Pages about one record are found by the record. */
const known = (texts: StaffTexts, words: Wording, visit: Seeing): ReadonlyArray<Known> => {
  const { session, site } = visit;
  if (session === null) return [];
  const { frame, titles } = texts;
  const topics: Readonly<Record<string, string | undefined>> = texts.topics;
  const page = ({ href, tag }: Navigation.Entry, icon: IconName, about: string): Known => ({
    href: href(),
    icon,
    name: titles[tag],
    about,
    topics: topics[tag] ?? "",
    contents: [],
  });
  return Array.flatten([
    Array.flatMap(Navigation.sectionsFor(session, site), ({ area, icon, pages }) =>
      Array.flatMap(pages, (one) =>
        Array.map(Navigation.allOf(one), (each) => {
          if (one.group === undefined) return page(each, icon, frame.areas[area]);
          // The menu and the heading have the name that it shares with others.
          const shared = Navigation.pageName(texts, one);
          const found = page(each, icon, `${frame.areas[area]} / ${shared}`);
          return { ...found, topics: `${found.topics} ${shared}` };
        }),
      ),
    ),
    Array.flatMap(Navigation.setupFor(session, site), ({ places }) =>
      Array.map(places, (place) => ({
        ...page(place, place.icon, frame.areas.setup),
        name: Navigation.placeName(texts, place),
        contents: contentsAt(texts, place),
      })),
    ),
    Array.map(reportsFor(visit), (name) =>
      other(
        StaffRoute.Report.href({ params: { name } }),
        "report",
        describedIn(texts, words)(name).title,
        titles.Reports,
      ),
    ),
    Array.map(pagesIn(site), ({ about, name, title }) => ({
      ...other(StaffRoute.PluginPage.href({ params: { name } }), "plug", words.translate(title), titles.PluginPages),
      topics: words.translate(about),
    })),
    visit.sees("Log")
      ? Array.map(TimelineKind.literals, (kind) =>
          other(StaffRoute.Log.href({ search: { kind } }), "note", texts.logs.views[kind], titles.Log),
        )
      : [],
    visit.sees("MailTemplates")
      ? Array.map(TemplateName.literals, (message) =>
          other(
            StaffRoute.MailTemplate.href({ params: { message } }),
            "mail",
            texts.templates.title[message],
            titles.MailTemplates,
          ),
        )
      : [],
    Array.map(Navigation.ownFor(session), (one) => page(one, one.icon, words.messages.common.account)),
  ]);
};

/**
 * The pages in which every word of a text is found. Whose name begins with it comes first, then whose name has it, then
 * what is also called so, and last where something is set that is.
 */
export const pagesFound = (
  texts: StaffTexts,
  words: Wording,
  visit: Seeing,
  text: string,
): ReadonlyArray<PageFound> => {
  const search = String.trim(text);
  if (search === "") return [];
  const fits = has(search);
  const beginsSo = String.startsWith(plain(search));
  return pipe(
    known(texts, words, visit),
    Array.dedupeWith((one, same) => one.href === same.href),
    Array.flatMap(({ contents, topics, ...page }) => {
      if (fits(page.name)) return [{ page, place: beginsSo(plain(page.name)) ? 0 : 1 }];
      if (fits(topics)) return [{ page, place: 2 }];
      const set = Array.filter(contents, fits);
      return Array.isReadonlyArrayEmpty(set) ? [] : [{ page: { ...page, about: words.format.list(set) }, place: 3 }];
    }),
    Array.sortWith(Struct.get("place"), Order.Number),
    Array.map(Struct.get("page")),
  );
};
