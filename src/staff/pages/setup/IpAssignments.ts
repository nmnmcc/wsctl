/** Which services have IP addresses or had them: of a range, or one address through all the time that it was given out. */
import { Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Pager } from "#components/Pager";
import { Part } from "#components/Record";
import { Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { IpAssignmentId, IpRangeId } from "#domain/Ids";

import { queries } from "../../Client.ts";
import { CustomerLink, ServiceLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class ListIpAssignments extends UiHttpApi.QueryService<ListIpAssignments>()("staff/ListIpAssignments", {
  ...queries,
  group: "staffServices",
  endpoint: "ipAssignments",
}) {}

const Sought = Schema.TaggedUnion({
  Range: { id: IpRangeId },
  Ip: { ip: Schema.String },
});

export const IpAssignments = Html.component({
  name: "IpAssignments",
  props: Schema.Struct({ of: Sought, before: Schema.optional(IpAssignmentId) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    found: {
      query: ListIpAssignments,
      args: ({ props: { before, of } }) => ({
        query: {
          ...(before === undefined ? {} : { before }),
          ...(of._tag === "Range" ? { rangeId: of.id } : { ip: of.ip }),
        },
      }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { setup, titles } = texts;
      const own = setup.ipRanges;
      const { before, of } = h.props;
      const isRange = of._tag === "Range";
      const hrefOf = (more: { readonly before?: IpAssignmentId }) =>
        isRange
          ? StaffRoute.IpRange.href({ params: { id: of.id }, search: more })
          : StaffRoute.IpRanges.href({ search: { ip: of.ip, ...more } });
      const list = Loaded(h, words, h.queries.found, (found) =>
        h.div.class("stack").children(
          Table(h, words, {
            rows: found.entries,
            key: ({ id }) => id,
            empty: { text: isRange ? words.messages.common.nothing : own.notIn, add: null },
            columns: [
              ...(isRange ? [{ name: own.any, cell: ({ ip }: { readonly ip: string }) => ip }] : []),
              { name: titles.Service, cell: ({ service }) => ServiceLink(h, words, visit, service) },
              { name: titles.Customer, cell: ({ customer }) => CustomerLink(h, words, visit, customer) },
              { name: own.since, isShort: true, cell: ({ givenAt }) => Recent(h, words, givenAt) },
              {
                name: own.until,
                isShort: true,
                cell: ({ returnedAt }) => (returnedAt === null ? own.current : Recent(h, words, returnedAt)),
              },
            ],
          }),
          Pager(h, before, found, hrefOf),
        ),
      );
      return isRange ? Part(h, { title: own.addresses }, list) : list;
    },
  })
  .pipe(Component.provide(ListIpAssignments.layer));
