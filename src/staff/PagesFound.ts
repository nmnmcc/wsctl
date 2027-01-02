/**
 * The pages that staff find by a few letters: by their names, by what else they are looked for, and by what is set there.
 * Every search for pages asks here, so that none knows what another one does not.
 */
import { Array, Option, Order, pipe, Result, Schema, String, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { Component } from "effect/ui";

import { finding } from "#components/Directory";
import type { IconName } from "#components/Icon";
import { pagesIn } from "#components/PluginPages";
import type { Wording } from "#components/Words";
import { ConnectionKind } from "#domain/Connections";
import { TimelineKind } from "#domain/Logs";
import { manualAddress } from "#domain/Manual";
import { AccountKind } from "#domain/Modules";
import type { PluginsView, PluginView } from "#domain/Plugins";
import { TemplateName } from "#domain/Templates";
import { folded } from "#domain/Unicode";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { connectionsOf, modulePlace } from "./Links.ts";
import * as Navigation from "./Navigation.ts";
import { reportsFor } from "./pages/reports/Listed.ts";
import { describedIn } from "./Reports.ts";
import { StaffRoute } from "./routes.ts";
import { type Contents, contentsAt, othersAt } from "./SetupPlaces.ts";
import type { Visit } from "./Visit.ts";

export interface PageFound {
  readonly href: string;
  readonly icon: IconName;
  readonly name: string;
  /** Where it is, and what of its contents was looked for. */
  readonly about: string;
  /** Whether something is set up there. */
  readonly isSetup: boolean;
}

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

interface Looking {
  readonly texts: StaffTexts;
  readonly words: Wording;
  readonly visit: Seeing;
  /** All that are installed. People look for other systems by their names, whether or not those are set up. */
  readonly plugins: ReadonlyArray<PluginView>;
}

/** What to ask for the plugins, which nobody needs before they look for something. */
export const pluginsFor = ({ sees }: Pick<Seeing, "sees">, text: string): {} | undefined =>
  String.isNonEmpty(String.trim(text)) && sees("Plugins") ? {} : undefined;

/** Those that were answered so far. */
export const pluginsIn = <E>(answer: AsyncResult.AsyncResult<PluginsView, E>): ReadonlyArray<PluginView> =>
  Option.match(AsyncResult.value(answer), { onNone: () => [], onSome: Struct.get("plugins") });

/** Where else somebody looks who has found nothing among the settings. */
export const placesElsewhere = ({ frame, search }: StaffTexts, text: string) => [
  { label: search.label, href: StaffRoute.Search.href({ search: { q: String.trim(text) } }), rel: undefined },
  { label: frame.manual, href: manualAddress, rel: "external" },
];

/** A page that has only a name. */
const other = (href: string, icon: IconName, name: string, about: string): Known => ({
  href,
  icon,
  name,
  about,
  isSetup: false,
  topics: "",
  contents: [],
});

/** A page where something is set up. */
const setting = (...page: Parameters<typeof other>): Known => ({ ...other(...page), isSetup: true });

const isAccount = Schema.is(AccountKind);

/**
 * What the plugins bring, each where it is set up. What needs no account, and whatever a plugin brings that is off, is
 * told by the page of the plugins.
 */
const broughtBy = ({ texts, visit, words }: Looking, { enabled, modules: all, name: plugin }: PluginView) => {
  const { kind: kinds } = texts.setup.plugins;
  const [systems, modules] = Array.partition(all, (module) =>
    module.kind === "importer" ? Result.succeed(module) : Result.fail(module),
  );
  const [accounts, others] = Array.partition(modules, (module) =>
    enabled && isAccount(module.kind) ? Result.succeed({ ...module, kind: module.kind }) : Result.fail(module),
  );
  const about = words.format.list(Array.dedupe(Array.map(others, ({ kind }) => kinds[kind])));
  return [
    // They are read whether or not their plugin is on.
    ...Array.flatMap(visit.sees("NewImport") ? systems : [], ({ label, name }) => [
      setting(
        StaffRoute.NewImport.href({ search: { system: name } }),
        "download",
        words.translate(label),
        kinds.importer,
      ),
    ]),
    ...Array.flatMap(accounts, ({ kind, label, name }) =>
      visit.sees("Connection")
        ? [setting(modulePlace[kind](name).href, "plug", words.translate(label), kinds[kind])]
        : [],
    ),
    ...(Array.isReadonlyArrayNonEmpty(others)
      ? [
          setting(
            StaffRoute.Plugins.href({ search: { open: plugin } }),
            "plug",
            words.format.list(Array.map(others, ({ label }) => words.translate(label))),
            about,
          ),
        ]
      : []),
  ];
};

/** Every page with a place of its own that somebody gets to. Pages about one record are found by the record. */
const known = (looking: Looking, contentsOf: Contents): ReadonlyArray<Known> => {
  const { plugins, texts, visit, words } = looking;
  const { session, site } = visit;
  if (session === null) return [];
  const { connections, frame, titles } = texts;
  const topics: Readonly<Record<string, string | undefined>> = texts.topics;
  const page = ({ href, tag }: Navigation.Entry, icon: IconName, about: string): Known => ({
    ...other(href(), icon, titles[tag], about),
    topics: topics[tag] ?? "",
  });
  const places = Array.flatMap(Navigation.setupFor(session, site), Struct.get("places"));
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
    Array.map(places, (place) => ({
      ...setting(place.href(), place.icon, Navigation.placeName(texts, place), frame.areas.setup),
      topics: topics[place.name] ?? "",
      contents: contentsOf(looking, place),
    })),
    // Those that have no place of their own, as only plugins bring what is connected there.
    visit.sees("Connections")
      ? Array.map(
          Array.filter(ConnectionKind.literals, (kind) => !Array.some(places, ({ name }) => name === kind)),
          (kind) => ({
            ...setting(connectionsOf(kind), "plug", connections.kinds[kind], titles.Connections),
            topics: topics[kind] ?? "",
          }),
        )
      : [],
    Array.map(Navigation.makingsFor(session, site), ({ href, icon, tag }) => other(href(null), icon, titles[tag], "")),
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
          setting(
            StaffRoute.MailTemplate.href({ params: { message } }),
            "mail",
            texts.templates.title[message],
            titles.MailTemplates,
          ),
        )
      : [],
    Array.flatMap(plugins, (plugin) => broughtBy(looking, plugin)),
    Array.map(Navigation.ownFor(session), (one) => page(one, one.icon, words.messages.common.account)),
  ]);
};

/**
 * The pages in which every word of a text is found. Whose name begins with it comes first, then whose name has it, then
 * what is also called so, and last where something is set that is.
 */
const foundWith =
  (contentsOf: Contents) =>
  (looking: Looking, text: string): ReadonlyArray<PageFound> => {
    const search = String.trim(text);
    if (search === "") return [];
    const fits = finding(search);
    const beginsSo = String.startsWith(folded(search));
    return pipe(
      known(looking, contentsOf),
      Array.dedupeWith((one, same) => one.href === same.href),
      Array.flatMap(({ contents, topics, ...page }) => {
        if (fits(page.name)) return [{ page, place: beginsSo(folded(page.name)) ? 0 : 1 }];
        if (fits(`${page.name} ${topics}`)) return [{ page, place: 2 }];
        const set = Array.filter(contents, fits);
        const about = looking.words.format.list(set);
        return Array.isReadonlyArrayEmpty(set) ? [] : [{ page: { ...page, about }, place: 3 }];
      }),
      Array.sortWith(Struct.get("place"), Order.Number),
      Array.map(Struct.get("page")),
    );
  };

export const pagesFound = foundWith(contentsAt);

/** The same where the rules stand beside them by themselves. */
export const pagesBesideRules = foundWith(othersAt);
