/** The people who sign in on the side of customers, and the way to find one of them. */
import { Array, Equal, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { DownloadButton } from "#components/Button";
import { Filter, FilterChoice, FilterSpan, FilterText } from "#components/Filter";
import { List } from "#components/List";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Several } from "#components/Several";
import { Breaking, Recent, Status } from "#components/Show";
import { Words } from "#components/Words";
import { OwnWay, type UserCounts, type UserCountsFilter, type UsersInFile } from "#domain/Users";

import { addresses, queries } from "../../Client.ts";
import { CustomerLink } from "../../Links.ts";
import { countOf, Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { SavedViews } from "../../SavedViews.ts";
import { stateCondition } from "../../States.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { waysIn } from "./Means.ts";
import { ListUsers } from "./UserAccounts.ts";

/** How many there are in each part of the list, of those that are looked for. */
class CountUsers extends UiHttpApi.QueryService<CountUsers>()("staff/CountUsers", {
  ...queries,
  group: "users",
  endpoint: "counts",
}) {}

type Search = Extract<StaffRoute, { readonly _tag: "Users" }>["search"];

/** What stays from one part of the list to the next. */
const describedIn = (search: Search): UserCountsFilter => Struct.pick(search, ["from", "search", "until", "way"]);

/** What makes a part of the list. */
type Part = Pick<Search, "state" | "twoStep">;

export const Users = Html.component({
  name: "Users",
  props: Schema.Struct({ route: StaffRoute.subset(["Users"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    users: { query: ListUsers, args: ({ props: { route } }) => ({ query: Struct.omit(route.search, ["saving"]) }) },
    counts: { query: CountUsers, args: ({ props: { route } }) => ({ query: describedIn(route.search) }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common, document, entrance, vocabulary } = words.messages;
      const { fields, list, people: own } = texts.customers;
      const { before, saving, ...filter } = h.props.route.search;
      const states = {
        unverified: own.emailUnverified,
        unattached: own.none,
        refused: own.refused,
        silent: own.silent,
      };
      const counts = AsyncResult.value(h.queries.counts);
      const now: Part = Struct.pick(filter, ["state", "twoStep"]);
      const tab = (name: keyof UserCounts, label: string, part: Part) => ({
        label,
        count: Option.getOrUndefined(Option.map(counts, (all) => words.format.number(all[name]))),
        isCurrent: Equal.equals(now, part),
        href: StaffRoute.Users.href({ search: { ...describedIn(filter), ...part } }),
      });
      const parts = [
        FilterText({ label: own.search, name: "search", value: filter.search }),
        FilterChoice({
          label: own.signInWith,
          name: "way",
          value: filter.way,
          options: Array.map(OwnWay.literals, (value) => ({ value, label: vocabulary.signInWay[value] })),
        }),
        FilterChoice({
          label: own.twoStep,
          name: "twoStep",
          value: filter.twoStep,
          options: [
            { value: "on", label: own.on },
            { value: "off", label: own.off },
          ],
        }),
        FilterSpan({
          label: fields.lastLogin,
          from: { name: "from", value: filter.from },
          until: { name: "until", value: filter.until },
        }),
      ];
      const tabs = [
        tab("all", common.all, {}),
        tab("oneStep", own.oneStep, { twoStep: "off" }),
        tab("unverified", states.unverified, { state: "unverified" }),
        tab("unattached", states.unattached, { state: "unattached" }),
        tab("refused", states.refused, { state: "refused" }),
        tab("silent", states.silent, { state: "silent" }),
      ];
      const mayExport = visit.may("customers.export");
      const fileOf = (which: UsersInFile) =>
        DownloadButton(h, visit.site, {
          label: texts.reports.exports.export,
          path: addresses.users.file({ query: which }),
        });
      return Page(h, {
        props: { title: texts.titles.Users },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [mayExport && fileOf(filter)],
            }),
            SavedViews(h, {
              props: {
                label: list.status,
                tabs,
                list: "Users",
                asked: { _tag: "Users", filter },
                parts: [stateCondition("state", list.status, states), ...parts],
                saving,
              },
            }),
            Filter(h, ...parts),
            Loaded(h, words, h.queries.users, (users) =>
              h.div.class("stack").children(
                Several(
                  h,
                  words,
                  {
                    rows: users.entries,
                    name: ({ name }) => name,
                    actions: mayExport
                      ? (chosen) => [
                          Array.isReadonlyArrayNonEmpty(chosen) &&
                            fileOf({ users: Array.map(chosen, Struct.get("id")) }),
                        ]
                      : false,
                  },
                  List(h, words, {
                    label: texts.titles.Users,
                    rows: users.entries,
                    name: ({ name }) => name,
                    href: ({ id }) => StaffRoute.User.href({ params: { id } }),
                    empty: Struct.keys(filter).length === 0 ? common.nothing : common.notFound,
                    first: { name: fields.name },
                    about: (row, { email }) => [row.div.class("faint small").children(Breaking(row, email))],
                    columns: [
                      {
                        name: own.accounts,
                        cell: (row, { accountCount, accounts }) =>
                          accountCount === 0
                            ? null
                            : row.div.children(
                                Array.map(accounts, (account) =>
                                  row.div.key(account.id).children(CustomerLink(row, words, visit, account)),
                                ),
                                accountCount > accounts.length &&
                                  row.div
                                    .key("others")
                                    .class("faint small")
                                    .children(document.others(words.format.count(accountCount - accounts.length))),
                              ),
                      },
                      {
                        name: own.role,
                        cell: (_, { accountCount, accounts }) =>
                          accountCount === 0
                            ? null
                            : words.format.list(
                                Array.dedupe(Array.map(accounts, ({ isOwner }) => (isOwner ? own.owner : own.contact))),
                              ),
                      },
                      {
                        name: own.signInWith,
                        cell: (_, user) => words.format.list(waysIn(words, user)),
                      },
                      {
                        name: own.twoStep,
                        cell: (row, { isTwoStep }) =>
                          isTwoStep ? Status(row, "good", own.on) : Status(row, "quiet", own.off),
                      },
                      {
                        name: entrance.signIn.email,
                        cell: (row, { isVerified }) =>
                          isVerified ? Status(row, "good", own.verified) : Status(row, "warn", own.unverified),
                      },
                      {
                        name: fields.lastLogin,
                        cell: (row, { lastLoginAt, lastLoginIp }) =>
                          lastLoginAt === null
                            ? fields.never
                            : row.div.children(
                                Recent(row, words, lastLoginAt),
                                row.div.class("faint small").children(lastLoginIp),
                              ),
                      },
                    ],
                  }),
                ),
                Pager(h, before, users, (more) => StaffRoute.Users.href({ search: { ...filter, ...more } }), {
                  all: countOf(tabs),
                }),
              ),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide([ListUsers.layer, CountUsers.layer]));
