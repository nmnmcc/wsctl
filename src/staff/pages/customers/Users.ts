/** The people who sign in on the side of customers, and the way to find one of them. */
import { Array, Equal, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Filter, FilterChoice, FilterSpan, FilterText } from "#components/Filter";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Recent, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { type ListedUser, OwnWay, type UserCounts, type UserCountsFilter } from "#domain/Users";

import { queries } from "../../Client.ts";
import { CustomerLink, UserLink } from "../../Links.ts";
import { countOf, Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { SavedViews } from "../../SavedViews.ts";
import { stateCondition } from "../../States.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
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
      const states = { unverified: own.emailUnverified, unattached: own.none, refused: own.refused };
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
      const ways = ({ signInWith, ways: theirs }: ListedUser) => [
        ...Array.flatMap(theirs, (way) => (way === "service" ? [] : [vocabulary.signInWay[way]])),
        ...signInWith,
      ];
      const tabs = [
        tab("all", common.all, {}),
        tab("oneStep", own.oneStep, { twoStep: "off" }),
        tab("unverified", states.unverified, { state: "unverified" }),
        tab("unattached", states.unattached, { state: "unattached" }),
        tab("refused", states.refused, { state: "refused" }),
      ];
      return Page(h, {
        props: { title: texts.titles.Users },
        view: (page) =>
          h.section.class("stack").children(
            page.title(h.h1),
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
                Table(h, words, {
                  rows: users.entries,
                  key: ({ id }) => id,
                  empty: { text: Struct.keys(filter).length === 0 ? common.nothing : common.notFound, add: null },
                  columns: [
                    {
                      name: fields.name,
                      cell: (user) =>
                        h.div.children(UserLink(h, visit, user), h.div.class("faint small").children(user.email)),
                    },
                    {
                      name: own.accounts,
                      cell: ({ accountCount, accounts }) =>
                        accountCount === 0
                          ? null
                          : h.div.children(
                              Array.map(accounts, (account) =>
                                h.div.key(account.id).children(CustomerLink(h, words, visit, account)),
                              ),
                              accountCount > accounts.length &&
                                h.div
                                  .key("others")
                                  .class("faint small")
                                  .children(document.others(words.format.count(accountCount - accounts.length))),
                            ),
                    },
                    {
                      name: own.role,
                      cell: ({ accountCount, accounts }) =>
                        accountCount === 0
                          ? null
                          : words.format.list(
                              Array.dedupe(Array.map(accounts, ({ isOwner }) => (isOwner ? own.owner : own.contact))),
                            ),
                    },
                    {
                      name: own.signInWith,
                      cell: (user) => words.format.list(ways(user)),
                    },
                    {
                      name: own.twoStep,
                      cell: ({ isTwoStep }) => (isTwoStep ? Status(h, "good", own.on) : Status(h, "quiet", own.off)),
                    },
                    {
                      name: entrance.signIn.email,
                      cell: ({ isVerified }) =>
                        isVerified ? Status(h, "good", own.verified) : Status(h, "warn", own.unverified),
                    },
                    {
                      name: fields.lastLogin,
                      cell: ({ lastLoginAt, lastLoginIp }) =>
                        lastLoginAt === null
                          ? fields.never
                          : h.div(Recent(h, words, lastLoginAt), h.div.class("faint small").children(lastLoginIp)),
                    },
                  ],
                }),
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
