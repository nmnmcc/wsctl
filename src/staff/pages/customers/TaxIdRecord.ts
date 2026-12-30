/**
 * Which taxes a customer pays and why: what tax authorities have said about their number, as evidence, with the way to ask
 * again, and what a service has said of their address.
 */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { DownloadButton } from "#components/Button";
import { Loaded } from "#components/Loaded";
import { Day, Facts, Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { CustomerView } from "#domain/Accounts";
import { CustomerId, TaxIdCheckId } from "#domain/Ids";
import { read } from "#domain/TaxId";
import { moduleName } from "#localization/Cells";

import { addresses, commands, queries } from "../../Client.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { taxesText } from "../../Taxes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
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
  reads: { words: Words, texts: Texts, visit: Visit },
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
      const { texts, visit, words } = h.reads;
      const { taxIds: own } = texts.customers;
      const { taxIds } = words.messages.document;
      const { format } = words;
      const { before, customer } = h.props;
      const { id, taxIdState } = customer;
      const current = Option.getOrNull(Option.map(read(customer.taxId), ({ text }) => text));
      return h.div.class("stack-l stack").children(
        h.div.class("stack").children(
          taxIdState === null && customer.taxId !== "" && h.p(own.none),
          h.div.class("row").children(
            taxIdState !== null && TaxIdBadge(h, words, taxIdState),
            taxIdState !== null &&
              visit.may("customers.change") &&
              CheckButton(h, { props: { subject: id, label: own.ask, success: own.asked } }),
            Option.exists(AsyncResult.value(h.queries.checks), ({ entries }) =>
              Array.isReadonlyArrayNonEmpty(entries),
            ) &&
              DownloadButton(h, visit.site, {
                label: texts.billing.pdf,
                path: addresses.customers.taxIdEvidence({ params: { id } }),
              }),
          ),
          Loaded(h, words, h.queries.standing, ({ last, nextOn, policy, told }) =>
            Facts(h, [
              [taxIds.authority, last === null ? null : moduleName(last.authority, words.naming)],
              [
                taxIds.registered,
                last === null || last.name + last.address === ""
                  ? null
                  : h.div(h.div(last.name), h.div.class("faint small written").children(last.address)),
              ],
              [own.taxes, taxesText(words, policy)],
              [
                own.told,
                told === null ? null : own.toldBy(moduleName(told.service, words.naming), format.day(told.askedOn)),
              ],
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
                  { name: taxIds.checkedAt, cell: ({ checkedAt }) => Recent(h, words, checkedAt) },
                  {
                    name: taxIds.result,
                    cell: ({ isValid, number }) =>
                      h.div(
                        TaxIdBadge(h, words, isValid === null ? "silent" : isValid ? "confirmed" : "unknown"),
                        // They had another one then.
                        number !== current && h.div.class("faint small").children(number),
                      ),
                  },
                  {
                    name: taxIds.reference,
                    cell: ({ reference }) => reference,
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
