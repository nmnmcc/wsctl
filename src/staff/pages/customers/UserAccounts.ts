/** The accounts that somebody gets into, on their own page and before a new customer is made for their address. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import { limitsIn } from "#components/Contact";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Day } from "#components/Show";
import { Table } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import { setOf } from "#domain/ContactRights";
import { UserId } from "#domain/Ids";
import { Email } from "#domain/Text";
import type { UserView } from "#domain/Users";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";
import { CustomerLink, type Reader } from "../../Links.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const group = "users";

export class GetUser extends UiHttpApi.QueryService<GetUser>()("staff/GetUser", {
  ...queries,
  group,
  endpoint: "get",
}) {}
export class ListUsers extends UiHttpApi.QueryService<ListUsers>()("staff/ListUsers", {
  ...queries,
  group,
  endpoint: "list",
}) {}

export const UserAccounts = <M>(
  h: Html.H<M>,
  { texts, visit, words }: { readonly texts: StaffTexts; readonly visit: Reader; readonly words: Wording },
  { accounts }: Pick<UserView, "accounts">,
) => {
  const { format, messages } = words;
  const { fields: labels, people: own } = texts.customers;
  const { rights, vocabulary } = messages;
  return Part(
    h,
    { title: own.accounts },
    Table(h, words, {
      rows: accounts,
      key: ({ id }) => id,
      empty: { text: own.none, add: null },
      columns: [
        {
          name: labels.name,
          cell: ({ company, id, name }) =>
            h.div(
              CustomerLink(h, words, visit, { id, name, group: null }),
              company !== "" && h.div.class("small faint").children(company),
            ),
        },
        { name: own.role, cell: ({ isOwner }) => (isOwner ? own.owner : own.contact) },
        {
          name: rights.permissions,
          cell: ({ rights: given }) =>
            given === null
              ? vocabulary.permissionSet.everything
              : h.div(
                  vocabulary.permissionSet[setOf(given.permissions)],
                  h.div.class("small faint").children(limitsIn(words, given)),
                ),
        },
        {
          name: own.lastEntered,
          cell: ({ lastEnteredAt }) =>
            lastEnteredAt === null ? labels.never : Day(h, words, format.dayOf(lastEnteredAt)),
        },
      ],
    }),
  );
};

/** The same of somebody who was just found. */
const Found = Html.component({
  name: "FoundAccounts",
  props: Schema.Struct({ id: UserId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { user: { query: GetUser, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => Loaded(h, h.reads.words, h.queries.user, (user) => UserAccounts(h, h.reads, user)),
  })
  .pipe(Component.provide([GetUser.layer]));

const Looking = Html.component({
  name: "KnownUser",
  props: Schema.Struct({ email: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts },
  queries: {
    // Nobody is asked about before the address is whole.
    users: {
      query: ListUsers,
      args: ({ props: { email } }) => (Schema.is(Email)(email) ? { query: { search: email } } : undefined),
    },
  },
  slots: ["choice"],
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { email } = h.props;
      const known = Option.flatMap(AsyncResult.value(h.queries.users), ({ entries }) =>
        Array.findFirst(entries, (user) => user.email === email),
      );
      return Option.match(known, {
        onNone: () => h.span.attr("hidden", ""),
        onSome: ({ id }) =>
          h.section
            .class("stack")
            .children(
              h.p.class("notice notice-warn").attr("role", "status").children(h.reads.texts.customers.add.known),
              Found(h, { key: id, props: { id } }),
              h.slots.choice,
            ),
      });
    },
  })
  .pipe(Component.provide([ListUsers.layer]));

/** Tells who has an address already, with the choice that the new account shall be theirs too. */
export const KnownUser = <M, C extends View.Children<M>[number]>(h: Html.H<M>, email: string, choice: C) =>
  Looking(h, { props: { email }, slots: { choice } });
