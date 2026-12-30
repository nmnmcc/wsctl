/**
 * The one search that finds everything, in front of whatever page is open.
 * While someone types it shows what it finds, and the pages whose names fit.
 * Without scripts, and for those who want to see more, it leads to a page
 * with the results.
 */
import { Array, Number, Option, pipe, Predicate, Schema, String, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Mount, UiHttpApi, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { Combobox } from "effect/ui/kit";

import { Icon } from "#components/Icon";
import { SentByKey } from "#components/SentByKey";
import { Words } from "#components/Words";
import { TimelineKind } from "#domain/Logs";
import { isEnough, mostOfKind } from "#domain/Search";
import { TemplateName } from "#domain/Templates";
import { normalized } from "#domain/Unicode";

import { queries } from "./Client.ts";
import { going } from "./Going.ts";
import { HitBadge, iconOfHit, kindNames, shown, summaryOf } from "./Hits.ts";
import * as Navigation from "./Navigation.ts";
import { reportsFor } from "./pages/reports/Listed.ts";
import { describedIn } from "./Reports.ts";
import { StaffRoute } from "./routes.ts";
import { withCommand } from "./Shortcuts.ts";
import { Texts } from "./Texts.ts";
import { Visit } from "./Visit.ts";

export class FindEverything extends UiHttpApi.QueryService<FindEverything>()("staff/FindEverything", {
  ...queries,
  group: "overview",
  endpoint: "search",
}) {}

const Message = UiSchema.TaggedEnum({
  Typed: { text: Schema.String },
  Opened: {},
  Closed: {},
  Picked: { href: Schema.String },
  /** Somebody wants all that there is, and not only the best of it. */
  Submitted: {},
});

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

export const SearchField = Html.component({
  name: "SearchField",
  model: Schema.Struct({ text: Schema.String, isOpen: Schema.Boolean }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    found: {
      query: FindEverything,
      args: ({ model: { text } }) => (isEnough(text) ? { query: { q: String.trim(text), each: 3 } } : undefined),
      debounce: "150 millis",
    },
  },
}).make({
  init: () => ({ text: "", isOpen: false }),
  update: ($, message) => {
    const leave = (href: string) =>
      Option.match(going(href), {
        onNone: () => $.model,
        onSome: (command) => $.set({ text: "", isOpen: false }).run(command),
      });
    return Message.match(message, {
      Typed: ({ text }) => ({ ...$.model, text }),
      Opened: () => ({ ...$.model, isOpen: true }),
      Closed: () => ({ ...$.model, isOpen: false }),
      Picked: ({ href }) => leave(href),
      Submitted: () => leave(StaffRoute.Search.href({ search: { q: String.trim($.model.text) } })),
    });
  },
  subscriptions: () => [
    HtmlSubscription.shortcuts([
      { key: "/", message: Message.Opened() },
      { key: "k", mod: true, message: Message.Opened(), whileTyping: true },
    ]),
  ],
  view: (h, { isOpen, text }) => {
    const { texts, visit, words } = h.reads;
    const { common } = words.messages;
    const { search: own, titles } = texts;
    const { found } = h.queries;
    const fits = has(text);
    const typed = String.trim(text);
    const system = visit.session?.system ?? null;

    const pages =
      visit.session === null || typed === ""
        ? []
        : pipe(
            [
              ...Array.flatMap(Navigation.sectionsFor(visit.session, visit.site), ({ area, icon, pages: open }) =>
                Array.flatMap(open, (one) =>
                  Array.map(Navigation.allOf(one), ({ href, tag }) => ({
                    href,
                    icon,
                    label: texts.titles[tag],
                    about: texts.frame.areas[area],
                  })),
                ),
              ),
              ...Array.flatMap(Navigation.setupFor(visit.session, visit.site), ({ places }) =>
                Array.map(places, (place) => ({
                  href: place.href,
                  icon: place.icon,
                  label: Navigation.placeName(texts, place),
                  about: texts.frame.areas.setup,
                })),
              ),
              ...Array.map(reportsFor(visit), (name) => ({
                href: () => StaffRoute.Report.href({ params: { name } }),
                icon: "report" as const,
                label: describedIn(texts, words)(name).title,
                about: titles.Reports,
              })),
              ...(visit.sees("Log")
                ? Array.map(TimelineKind.literals, (kind) => ({
                    href: () => StaffRoute.Log.href({ search: { kind } }),
                    icon: "note" as const,
                    label: texts.logs.views[kind],
                    about: titles.Log,
                  }))
                : []),
              ...(visit.sees("MailTemplates")
                ? Array.map(TemplateName.literals, (message) => ({
                    href: () => StaffRoute.MailTemplate.href({ params: { message } }),
                    icon: "mail" as const,
                    label: texts.templates.title[message],
                    about: titles.MailTemplates,
                  }))
                : []),
              ...Array.map(Navigation.ownFor(visit.session), ({ href, icon, tag }) => ({
                href,
                icon,
                label: texts.titles[tag],
                about: common.account,
              })),
            ],
            Array.filter(({ label }) => fits(label)),
            Array.dedupeWith((one, other) => one.href() === other.href()),
            Array.take(5),
            Array.map(({ about, href, icon, label }) => ({
              value: href(),
              label,
              group: own.pages,
              icon,
              about,
              state: null,
            })),
          );
    const names = kindNames(texts);
    const show = shown(words);
    const kinds = isEnough(text) ? Option.getOrElse(AsyncResult.value(found), () => []) : [];
    /** Of each kind that has too many, nobody has counted more. */
    const count = Number.sumAll(Array.map(kinds, Struct.get("count")));
    const amount = words.format.number(count);
    const isWhole = Array.every(kinds, (kind) => kind.count < mostOfKind);
    const hits = pipe(
      kinds,
      Array.flatMap(({ entries, kind }) =>
        Array.map(entries, (hit) => {
          const { href, name } = show(hit);
          return {
            value: href,
            label: name,
            group: names[kind],
            icon: iconOfHit[kind],
            about: summaryOf(words, hit),
            state: HitBadge(h, { texts, words }, hit),
          };
        }),
      ),
      // Until the answer to the last letter is there, nothing is offered that it would not have.
      Array.filter(({ about, group, label }) => !found.waiting || fits(`${label} ${group} ${about}`)),
    );
    const items = Array.dedupeWith([...pages, ...hits], (one, other) => one.value === other.value);
    const of = new Map(Array.map(items, (item) => [item.value, item] as const));
    const said = found.waiting ? common.loading : isEnough(text) ? own.nothing : own.tooShort;
    const page = StaffRoute.Search.href(typed === "" ? {} : { search: { q: typed } });

    return h.div.class("search").children(
      h.a
        .class("search-open")
        .attrs({
          href: page,
          "aria-keyshortcuts": Array.join(["Control+K", "Meta+K", ...Array.fromNullishOr(visit.hinted("/"))], " "),
        })
        .on("click", Message.Opened(), { preventDefault: true })
        .children(Icon(h, "search"), h.span(own.label), h.kbd(withCommand(texts, system, "K"))),
      h.dialog
        .class("panel palette")
        .attr("aria-label", own.label)
        .modal(isOpen)
        .on("cancel", Message.Closed())
        .children(
          Combobox(h, {
            props: {
              open: false,
              inline: true,
              value: null,
              items: Array.map(items, ({ group, label, value }) => ({ group, label, value })),
              inputValue: text,
              autoHighlight: true,
              filter: "none",
            },
            onEmit: {
              Picked: ({ value }) => (Predicate.isString(value) ? Message.Picked({ href: value }) : undefined),
              RequestedInputValue: ({ inputValue, reason }) =>
                reason === "input-change" || reason === "input-clear" ? Message.Typed({ text: inputValue }) : undefined,
              RequestedOpen: () => undefined,
              RequestedClose: () => undefined,
              Highlighted: () => undefined,
              Settled: () => undefined,
            },
            view: (combobox) =>
              h.form
                .class("palette-form")
                .attrs({ method: "get", action: StaffRoute.Search.href() })
                .onMount(SentByKey().pipe(Mount.map(() => Message.Submitted())))
                .on("submit", Message.Submitted())
                .children(
                  h.div.class("palette-head").children(
                    Icon(h, "search"),
                    combobox.input(
                      h.input.attrs({
                        // As a field of the type for searches it would take the key that closes the window to become empty.
                        type: "text",
                        inputmode: "search",
                        name: "q",
                        "aria-label": own.label,
                        autofocus: isOpen ? "" : undefined,
                      }),
                    ),
                    h.button
                      .class("tag")
                      .attrs({ type: "button", title: common.close })
                      .on("click", Message.Closed())
                      .children("Esc"),
                  ),
                  combobox.empty(h.div.class("palette-empty")).children(typed === "" ? null : said),
                  combobox.list(h.div.class("palette-list")).children(
                    ...Array.map(combobox.groups, ({ items: some, key: group = "" }) =>
                      combobox.group({ element: h.div, group }).children(
                        combobox.groupLabel({ element: h.div.class("menu-title"), group }).children(group),
                        ...Array.flatMap(some, ({ label, value }) => {
                          const item = of.get(value);
                          return item === undefined
                            ? []
                            : [
                                combobox
                                  .item({ element: h.div, value })
                                  .class("palette-entry")
                                  .children(
                                    Icon(h, item.icon),
                                    h.span.class("palette-name").children(label),
                                    h.span.class("palette-about").children(item.about),
                                    item.state,
                                  ),
                              ];
                        }),
                      ),
                    ),
                  ),
                  combobox
                    .status(h.div.class("unseen"))
                    .children(typed === "" ? null : own.found(words.format.count(items.length))),
                  isEnough(text) &&
                    // Where nothing is found, the page with all results has none either.
                    (found.waiting || Array.isReadonlyArrayNonEmpty(items)) &&
                    h.button
                      .class("palette-all")
                      .attr("type", "submit")
                      .children(
                        count === 0 ? own.all : own.allOf(isWhole ? amount : own.atLeast(amount)),
                        h.kbd(withCommand(texts, system, "Enter")),
                      ),
                ),
          }),
        ),
    );
  },
});
