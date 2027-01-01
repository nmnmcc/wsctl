/** The domains of all customers, and what staff do with several of them at once. */
import { Array, Option, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import { Filter, FilterChoice, FilterOrder, FilterText } from "#components/Filter";
import { List } from "#components/List";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Several } from "#components/Several";
import { Day, Status } from "#components/Show";
import { DomainBadge, LeadingBadge } from "#components/Status";
import { Words } from "#components/Words";
import { named } from "#domain/AllBut";
import { addDays } from "#domain/CalendarDate";
import { DomainSequence, DomainStanding, ListedName, soonDays, StaffDomainFilter } from "#domain/Domains";
import { addressIn } from "#domain/Site";
import { moduleName } from "#localization/Cells";

import { addresses, commands, queries } from "../../Client.ts";
import { ForWhom } from "../../ForWhom.ts";
import { CustomerLink } from "../../Links.ts";
import { countOf, Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { SavedViews } from "../../SavedViews.ts";
import { Selection } from "../../Selection.ts";
import { stateViews } from "../../States.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { HoldingsActions } from "./ManyHoldings.ts";
import { Recurring } from "./Recurring.ts";

class ListDomains extends UiHttpApi.QueryService<ListDomains>()("staff/ListDomains", {
  ...queries,
  group: "staffDomains",
  endpoint: "names",
}) {}
class LookAgain extends UiHttpApi.CommandService<LookAgain>()("staff/LookAgain", {
  ...commands,
  group: "staffHosted",
  endpoint: "lookAgain",
}) {}

const LookAgainButton = Action.make("LookAgainButton", Schema.Null, { command: LookAgain, args: () => ({}) });

class CountDomains extends UiHttpApi.QueryService<CountDomains>()("staff/CountDomains", {
  ...queries,
  group: "staffDomains",
  endpoint: "counts",
}) {}

type Search = Extract<StaffRoute, { readonly _tag: "Domains" }>["search"];

/** Whether a name is registered here. Of others nothing is known but where they lead. */
const isRegistered = ListedName.guards.Domain;

/** What the address says of the list, and not of what stands in front of it. */
const filterOf = (search: Search): StaffDomainFilter => Struct.pick(search, Struct.keys(StaffDomainFilter.fields));

export const Domains = Html.component({
  name: "Domains",
  props: Schema.Struct({ route: StaffRoute.subset(["Domains"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    domains: { query: ListDomains, args: ({ props: { route } }) => ({ query: filterOf(route.search) }) },
    counts: {
      query: CountDomains,
      args: ({ props: { route } }) => ({ query: Struct.omit(filterOf(route.search), ["before", "order", "status"]) }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common, registry, vocabulary } = words.messages;
      const { sales, titles } = texts;
      const own = sales.domains;
      const { edit, saving } = h.props.route.search;
      const filter = filterOf(h.props.route.search);
      const { customerId, nameserver, orderId } = filter;
      const kept = Struct.omit(filter, ["before", "status"]);
      const states: Readonly<Record<DomainStanding, string>> = {
        ...vocabulary.domainStatus,
        ...own.states,
        expiring: own.states.expiring(words.format.count(soonDays)),
      };
      const counts = AsyncResult.value(h.queries.counts);
      const sorting = DomainSequence.sorting(filter);
      const soon = addDays(words.today, soonDays);
      const parts = [
        FilterText({ label: own.search, name: "search", value: filter.search }),
        FilterChoice({
          label: sales.state,
          name: "status",
          value: filter.status,
          options: Array.map(DomainStanding.literals, (value) => ({ value, label: states[value] })),
        }),
        FilterChoice({
          label: own.registrar,
          name: "registrar",
          value: filter.registrar,
          options: Array.flatMap(Record.toEntries(words.naming.modules), ([value, { kind }]) =>
            kind === "registrar" ? [{ value, label: moduleName(value, words.naming) }] : [],
          ),
        }),
        FilterChoice({
          label: texts.catalog.extensions.extension,
          name: "extension",
          value: filter.extension,
          options: Array.map(
            Option.match(counts, {
              onNone: () => (filter.extension === undefined ? [] : [named(filter.extension)]),
              onSome: Struct.get("extensions"),
            }),
            (value) => ({ value, label: words.format.host(value) }),
          ),
        }),
        FilterChoice({
          label: sales.domain.autoRenew,
          name: "renewal",
          value: filter.renewal,
          options: [
            { value: "automatic", label: sales.domain.isOn },
            { value: "manual", label: sales.domain.isOff },
          ],
        }),
      ];

      const actions = (chosen: ReadonlyArray<ListedName>) => {
        const registered = Array.filter(chosen, isRegistered);
        const { currency = null } = registered[0]?.recurring ?? {};
        const isOne = Array.every(registered, ({ recurring }) => recurring.currency.code === currency?.code);
        return [
          HoldingsActions(h, {
            props: {
              route: h.props.route,
              services: [],
              domains: Array.map(registered, Struct.get("id")),
              currency: isOne ? currency : null,
              customers: Array.dedupe(Array.map(chosen, ({ customer }) => customer.id)),
            },
          }),
        ];
      };

      const tabs = stateViews(words, {
        names: {
          active: states.active,
          expiring: states.expiring,
          late: states.late,
          differing: states.differing,
          elsewhere: states.elsewhere,
        },
        counts: Option.getOrElse(counts, () => ({})),
        all: Option.getOrUndefined(Option.map(counts, Struct.get("all"))),
        now: filter.status,
        href: (status) => StaffRoute.Domains.href({ search: { ...kept, ...(status && { status }) } }),
      });

      return Page(h, {
        props: { title: titles.Domains },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                // Whoever sees what is wrong with these has mended it somewhere, and wants to know whether it helped.
                (filter.status === "elsewhere" || filter.status === "unsafe") &&
                  visit.may("services.change") &&
                  LookAgainButton(h, { props: { subject: null, label: own.lookAgain, success: own.ordered } }),
                Opening(h, {
                  props: {
                    label: titles.NewDomain,
                    needs: "services.change",
                    href:
                      customerId === undefined
                        ? StaffRoute.Domains.href({ search: { ...filter, edit: "new" } })
                        : StaffRoute.NewDomain.href({ params: { id: customerId } }),
                  },
                }),
                visit.sees("EnterHoldings") &&
                  LinkButton(h, { label: titles.EnterHoldings, href: StaffRoute.EnterHoldings.href() }),
                LinkButton(h, {
                  label: texts.reports.exports.export,
                  icon: "download",
                  href: addressIn(
                    visit.site,
                    addresses.staffDomains.file({ query: Struct.omit(filter, ["before", "order"]) }),
                  ),
                }).attrs({ rel: "external", download: "" }),
              ],
            }),
            ForWhom(h, { props: { of: "NewDomain", isOpen: edit === "new" } }),
            SavedViews(h, {
              props: {
                label: sales.state,
                tabs,
                list: "Domains",
                asked: { _tag: "Domains", filter: Struct.omit(filter, ["before"]) },
                parts,
                saving,
              },
            }),
            Filter(
              h,
              ...parts,
              FilterOrder(sorting, {
                added: own.added,
                name: titles.Domain,
                customer: titles.Customer,
                expiresOn: own.expiresOn,
              }),
            ),
            Selection(h, { props: { customerId, by: [orderId, nameserver], whole: StaffRoute.Domains.href() } }),
            Loaded(h, words, h.queries.domains, ({ entries, next }) =>
              h.div.class("stack").children(
                Several(
                  h,
                  words,
                  {
                    rows: entries,
                    name: ({ name }) => words.format.host(name),
                    actions: visit.may("services.change") && actions,
                  },
                  List(h, words, {
                    label: titles.Domains,
                    rows: entries,
                    name: ({ name }) => words.format.host(name),
                    href: ListedName.match({
                      Domain: ({ id }) => StaffRoute.Domain.href({ params: { id } }),
                      External: ({ id }) => StaffRoute.Service.href({ params: { id } }),
                    }),
                    empty: Array.isReadonlyArrayEmpty(Struct.keys(filter)) ? common.nothing : common.notFound,
                    sorting,
                    first: { name: titles.Domain, by: "name" },
                    columns: [
                      {
                        name: titles.Customer,
                        by: "customer",
                        cell: (row, { customer }) => CustomerLink(row, words, visit, customer),
                      },
                      {
                        name: sales.state,
                        cell: (row, name) =>
                          !isRegistered(name)
                            ? Status(row, "quiet", own.states.external)
                            : name.isDiffering && name.status === "active"
                              ? Status(row, "warn", own.differs)
                              : DomainBadge(row, words, name.status),
                      },
                      {
                        name: own.expiresOn,
                        by: "expiresOn",
                        cell: (row, name) =>
                          !isRegistered(name) || name.expiresOn === null
                            ? null
                            : row.span
                                .class(name.status === "active" && name.expiresOn <= soon && "late")
                                .children(Day(row, words, name.expiresOn)),
                      },
                      {
                        name: sales.domain.autoRenew,
                        cell: (_, name) =>
                          !isRegistered(name) ? null : name.autoRenew ? sales.domain.isOn : sales.domain.isOff,
                      },
                      {
                        name: own.registrar,
                        cell: (_, name) =>
                          !isRegistered(name)
                            ? own.states.external
                            : name.registrar === null
                              ? null
                              : moduleName(name.registrar, words.naming),
                      },
                      {
                        name: registry.hosted.leads,
                        cell: (row, { sight }) =>
                          sight === null
                            ? null
                            : sight.leading === "here" && sight.server !== null
                              ? Status(row, "good", sight.server)
                              : LeadingBadge(row, words, sight.leading),
                      },
                      {
                        name: own.certificateUntil,
                        cell: (row, { sight }) =>
                          sight === null || sight.validUntil === null
                            ? null
                            : row.span
                                .class(sight.certificateState !== "valid" && "late")
                                .children(Day(row, words, words.format.dayOf(sight.validUntil))),
                      },
                      {
                        name: sales.price,
                        isNumber: true,
                        cell: (row, name) =>
                          isRegistered(name)
                            ? Recurring(row, words, name.recurring, sales.order.years(words.format.count(name.years)))
                            : null,
                      },
                    ],
                  }),
                ),
                Pager(
                  h,
                  filter.before,
                  { entries, next },
                  (more) => StaffRoute.Domains.href({ search: { ...Struct.omit(filter, ["before"]), ...more } }),
                  { all: countOf(tabs) },
                ),
              ),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide([ListDomains.layer, CountDomains.layer, LookAgain.layer]));
