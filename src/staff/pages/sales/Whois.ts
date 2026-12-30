/** Which of some names are free, with what they cost, and what the registry says of any of them. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Filter, FilterText } from "#components/Filter";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head, Part } from "#components/Record";
import { type Mood, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Whois as Record } from "#components/Whois";
import { Words } from "#components/Words";
import type { DomainLookup, LookedUp } from "#domain/DomainLookups";
import { HostName } from "#domain/Text";

import { outside } from "../../Client.ts";
import { CustomerLink, DomainLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

export class LookUpDomain extends UiHttpApi.QueryService<LookUpDomain>()("staff/LookUpDomain", {
  ...outside,
  group: "staffDomains",
  endpoint: "whois",
}) {}
class FindNames extends UiHttpApi.QueryService<FindNames>()("staff/FindNames", {
  ...outside,
  group: "staffDomains",
  endpoint: "lookUp",
}) {}

const moods = {
  available: "good",
  premium: "warn",
  taken: "quiet",
  unknown: "info",
} as const satisfies Readonly<Record<LookedUp["state"], Mood>>;

/** What the registry says of one of them. */
const Said = Html.component({
  name: "RegistrySaid",
  props: Schema.Struct({ name: HostName }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words },
  queries: { record: { query: LookUpDomain, args: ({ props: { name } }) => ({ params: { name } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { words } = h.reads;
      return Part(
        h,
        { title: words.messages.registry.whois.title(words.format.host(h.props.name)) },
        h.div
          .attr("aria-live", "polite")
          .children(Loaded(h, words, h.queries.record, (record) => Record(h, words, record))),
      );
    },
  })
  .pipe(Component.provide(LookUpDomain.layer));

export const Whois = Html.component({
  name: "Whois",
  props: Schema.Struct({ route: StaffRoute.subset(["Whois"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    found: {
      query: FindNames,
      args: ({
        props: {
          route: {
            search: { extensions, name: names },
          },
        },
      }) =>
        names === undefined ? undefined : { query: { names, ...(extensions === undefined ? {} : { extensions }) } },
    },
  },
})

  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { sales, titles } = texts;
      const own = sales.whois;
      const { search } = h.props.route;
      const amount = (money: LookedUp["cost"]) => (money === null ? "–" : format.money(money));

      /** The one that somebody asked about, or the only one if somebody has it. */
      const asked = ({ names }: DomainLookup): HostName | null => {
        const [first, ...others] = names;
        if (search.record !== undefined) return search.record;
        return first !== undefined && others.length === 0 && first.state === "taken" ? first.name : null;
      };
      const wayOn = ({ isOffered, name, state }: LookedUp) =>
        state !== "taken" && isOffered && visit.sees("NewOrder")
          ? h.a
              .attrs({
                href: StaffRoute.NewOrder.href({ search: { domain: name } }),
                "aria-label": messages.common.about(own.register, format.host(name)),
              })
              .children(own.register)
          : h.a
              .attrs({
                href: StaffRoute.Whois.href({ search: { ...search, record: name } }),
                "aria-label": messages.registry.whois.title(format.host(name)),
              })
              .children(messages.registry.whois.link);

      const answered = (found: DomainLookup) => {
        const record = asked(found);
        return h.div.class("stack stack-l").children(
          found.others.length > 0 && h.p(own.noNames(format.list(found.others))),
          Array.isReadonlyArrayNonEmpty(found.names) &&
            Table(h, words, {
              rows: found.names,
              key: ({ name }) => name,
              empty: { text: messages.common.none, add: null },
              current: record ?? undefined,
              columns: [
                {
                  name: titles.Domain,
                  cell: ({ domain, name }) =>
                    domain === null
                      ? h.strong(format.host(name))
                      : h.div.children(
                          DomainLink(h, words, visit, { id: domain.id, name }),
                          h.div.class("faint small").children(CustomerLink(h, words, visit, domain.customer)),
                        ),
                },
                { name: sales.state, cell: ({ state }) => Status(h, moods[state], own.states[state]) },
                { name: own.cost, isNumber: true, cell: ({ cost }) => amount(cost) },
                { name: own.firstYear, isNumber: true, cell: ({ price }) => amount(price) },
                { name: null, cell: wayOn },
              ],
            }),
          record !== null && Said(h, { key: record, props: { name: record } }),
        );
      };

      return Page(h, {
        props: { title: titles.Whois },
        view: (page) =>
          h.section
            .class("stack")
            .children(
              Head(h, { title: page.title(h.h1) }),
              Filter(
                h,
                FilterText({ label: own.names, name: "name", value: search.name }),
                FilterText({ label: own.extensions, name: "extensions", value: search.extensions }),
              ),
              search.name !== undefined &&
                h.div.attr("aria-live", "polite").children(Loaded(h, words, h.queries.found, answered)),
            ),
      });
    },
  })
  .pipe(Component.provide(FindNames.layer));
