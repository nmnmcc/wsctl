/** The accounts that somebody gets into, on their own page and before a new customer is made for their address. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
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
              CustomerLink(h, words, visit, { id, name }),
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
export const FoundAccounts = Html.component({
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

/**
 * Finds out whether somebody signs in with an address already, for what a form shows then. The page provides
 * `ListUsers`.
 */
export const KnownUser = Html.component({
  name: "KnownUser",
  props: Schema.Struct({ email: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    // Nobody is asked about before the address is whole.
    users: {
      query: ListUsers,
      args: ({ props: { email } }) => (Schema.is(Email)(email) ? { query: { search: email } } : undefined),
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: ({ props: { email }, queries: { users } }) => ({
    known: Option.getOrNull(
      Option.flatMap(AsyncResult.value(users), ({ entries }) =>
        Option.map(
          Array.findFirst(entries, (user) => user.email === email),
          Struct.get("id"),
        ),
      ),
    ),
  }),
});

/** Says that an account for the address would belong to somebody who is there already. */
export const KnownNotice = <M>(h: Html.H<M>, { texts }: { readonly texts: StaffTexts }) =>
  h.p.class("notice notice-warn").attr("role", "status").children(texts.customers.add.known);
