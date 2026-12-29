/** The staff, who of them has connected an account at the service of the company, and with what else they get in. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Recent, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { IdentityProviderId } from "#domain/Ids";

import { queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";

class ListColleagues extends UiHttpApi.QueryService<ListColleagues>()("staff/ListProviderColleagues", {
  ...queries,
  group: "identityProviders",
  endpoint: "colleagues",
}) {}

export const SignInColleagues = Html.component({
  name: "SignInColleagues",
  props: Schema.Struct({ id: IdentityProviderId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { colleagues: { query: ListColleagues, args: ({ props }) => ({ params: props }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { admins, identityProviders: own } = texts.setup;
      return Part(
        h,
        { title: texts.titles.Admins },
        Loaded(h, words, h.queries.colleagues, (colleagues) =>
          Table(h, words, {
            rows: colleagues,
            key: ({ id }) => id,
            empty: { add: null },
            columns: [
              {
                name: texts.setup.name,
                cell: ({ id, name }) =>
                  h.a
                    .attr("href", StaffRoute.Admin.href({ params: { id } }))
                    .children(h.span.class("words").children(name)),
              },
              { name: admins.role, cell: ({ role }) => role },
              {
                name: own.account,
                isName: true,
                cell: ({ account }) =>
                  account === null ? Status(h, "quiet", own.unconnected) : (account.email ?? own.connected),
              },
              {
                name: own.lastUsed,
                isShort: true,
                cell: ({ account }) =>
                  account === null || account.lastUsedAt === null ? null : Recent(h, words, account.lastUsedAt),
              },
              {
                name: own.others,
                cell: ({ others }) => format.list(Array.map(others, (way) => messages.vocabulary.signInWay[way])),
              },
              {
                name: own.emergency,
                isShort: true,
                cell: ({ isEmergency }) => isEmergency && Status(h, "good", messages.common.yes),
              },
            ],
          }),
        ),
      );
    },
  })
  .pipe(Component.provide(ListColleagues.layer));
