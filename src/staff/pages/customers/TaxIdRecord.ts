/** What tax authorities have said about the number of a customer, as evidence, and the way to ask again. */
import { Array, Schema, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Loaded } from "#components/Loaded";
import { Day, Facts, Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { CustomerView } from "#domain/Accounts";
import { CustomerId, TaxIdCheckId } from "#domain/Ids";
import { moduleName } from "#localization/Cells";

import { commands, queries } from "../../Client.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { taxesText } from "../../Taxes.ts";
import { Texts } from "../../Texts.ts";
import { TaxIdBadge } from "./TaxIdBadge.ts";

class ListChecks extends UiHttpApi.QueryService<ListChecks>()("staff/ListTaxIdChecks", {
  ...queries,
  group: "customers",
  endpoint: "taxIdChecks",
}) {}
class GetTaxStanding extends UiHttpApi.QueryService<GetTaxStanding>()("staff/GetTaxStanding", {
  ...queries,
  group: "customers",
  endpoint: "taxStanding",
}) {}
class CheckTaxId extends UiHttpApi.CommandService<CheckTaxId>()("staff/CheckTaxId", {
  ...commands,
  group: "customers",
  endpoint: "checkTaxId",
}) {}

const CheckButton = Action.make("CheckButton", CustomerId, {
  command: CheckTaxId,
  args: (id) => ({ params: { id } }),
});

export const TaxIdRecord = Html.component({
  name: "TaxIdRecord",
  props: Schema.Struct({
    customer: Schema.Struct(Struct.pick(CustomerView.fields, ["id", "taxId", "taxIdState"])),
    /** Checks before this one are listed. */
    before: Schema.optionalKey(TaxIdCheckId),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    standing: { query: GetTaxStanding, args: ({ props }) => ({ params: { id: props.customer.id } }) },
    checks: {
      query: ListChecks,
      args: ({ props: { before, customer } }) => ({
        params: { id: customer.id },
        query: before === undefined ? {} : { before },
      }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { taxIds: own } = texts.customers;
      const { before, customer } = h.props;
      const { id, taxIdState } = customer;
      return h.div.class("stack-l stack").children(
        h.div.class("stack").children(
          taxIdState === null
            ? h.p(own.none)
            : h.div
                .class("row")
                .children(
                  TaxIdBadge(h, texts, taxIdState),
                  CheckButton(h, { props: { subject: id, label: own.ask, success: own.asked } }),
                ),
          Loaded(h, words, h.queries.standing, ({ nextOn, policy }) =>
            Facts(h, [
              [own.taxes, taxesText(words, policy)],
              [own.next, nextOn === null ? null : Day(h, words, nextOn)],
            ]),
          ),
        ),
        Loaded(h, words, h.queries.checks, (checks) =>
          h.div.class("stack").children(
            Array.isReadonlyArrayNonEmpty(checks.entries) &&
              Table(h, words, {
                rows: checks.entries,
                key: ({ id: entry }) => entry,
                empty: { add: null },
                columns: [
                  { name: own.checkedAt, cell: ({ checkedAt }) => Recent(h, words, checkedAt) },
                  {
                    name: texts.setup.state,
                    cell: ({ isValid }) => TaxIdBadge(h, texts, isValid ? "confirmed" : "unknown"),
                  },
                  {
                    name: own.reference,
                    cell: ({ authority, reference }) =>
                      h.div(h.div(reference), h.div.class("faint small").children(moduleName(authority, words.naming))),
                  },
                  { name: texts.customers.fields.taxId, cell: ({ number }) => number },
                  {
                    name: own.registered,
                    cell: ({ address, name }) =>
                      h.div(h.div(name), h.div.class("faint small written").children(address)),
                  },
                ],
              }),
            Pager(h, before, checks, (more) =>
              StaffRoute.CustomerProfile.href({ params: { id }, search: { form: "tax", ...more } }),
            ),
          ),
        ),
      );
    },
  })
  .pipe(Component.provide([GetTaxStanding.layer, ListChecks.layer, CheckTaxId.layer]));
