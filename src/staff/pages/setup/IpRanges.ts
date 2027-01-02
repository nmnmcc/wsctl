/** The ranges of IP addresses that services get theirs of, how full they are, and who has or had an address. */
import { Array, Option, Schema, String } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Heading } from "#components/Editing";
import { Find } from "#components/Find";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Part } from "#components/Record";
import { Notice } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { IpRangeId } from "#domain/Ids";
import { IpAddress, writtenAs } from "#domain/Network";

import { queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { IpAssignments } from "./IpAssignments.ts";
import { AddForm, AddIpRange, ListRangedServers, RangeInputs } from "./IpRangeForm.ts";

class ListIpRanges extends UiHttpApi.QueryService<ListIpRanges>()("staff/ListIpRanges", {
  ...queries,
  group: "setup",
  endpoint: "ipRanges",
}) {}

const { IpRange: address } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({ Added: { id: IpRangeId } });

const read = Schema.decodeOption(IpAddress);

export const IpRanges = Html.component({
  name: "IpRanges",
  props: Schema.Struct({ route: StaffRoute.subset(["IpRanges"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: {
    ranges: { query: ListIpRanges, args: () => ({}) },
    servers: { query: ListRangedServers, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: { Added: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { setup, titles } = texts;
      const own = setup.ipRanges;
      const { format } = words;
      const { edit, before, ip = "" } = h.props.route.search;
      const add = { label: own.add, href: StaffRoute.IpRanges.href({ search: { edit: "new" } }) };
      const back = StaffRoute.IpRanges.href();
      const sought = read(ip);
      return Page(h, {
        props: { title: titles.IpRanges },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Heading(h, page.title(h.h1), add),
            Loaded(
              h,
              words,
              AsyncResult.all({ ranges: h.queries.ranges, servers: h.queries.servers }),
              ({ ranges, servers }) =>
                h.div.class("stack stack-l").children(
                  Table(h, words, {
                    rows: ranges,
                    key: ({ id }) => id,
                    empty: { text: own.none, add },
                    columns: [
                      {
                        name: setup.name,
                        cell: ({ id, name }) =>
                          h.a.attr("href", StaffRoute.IpRange.href({ params: { id } })).children(name),
                      },
                      { name: own.network, cell: ({ network }) => writtenAs(network) },
                      {
                        name: own.servers,
                        cell: (range) =>
                          format.list(
                            Array.map(
                              Array.filter(servers, ({ id }) => Array.contains(range.servers, id)),
                              ({ name }) => name,
                            ),
                          ),
                      },
                      {
                        name: own.used,
                        isNumber: true,
                        cell: ({ given, size }) =>
                          size === null
                            ? format.number(given)
                            : setup.servers.ofAll(format.number(given), format.number(size)),
                      },
                    ],
                  }),
                  Part(
                    h,
                    { title: own.find },
                    Find(h, words, { address: back, label: own.any, name: "ip", sought: ip, look: "side" }),
                    String.isNonEmpty(ip) && Option.isNone(sought) && Notice(h, "warn", own.unreadable),
                    Option.isSome(sought) &&
                      IpAssignments(h, { key: sought.value, props: { of: { _tag: "Ip", ip: sought.value }, before } }),
                  ),
                  Front(h, {
                    props: { name: "edit", title: edit === "new" ? own.add : null },
                    slots: {
                      form:
                        edit !== "new"
                          ? null
                          : AddForm(h, {
                              props: {
                                subject: null,
                                initial: {
                                  name: "",
                                  network: "",
                                  gateway: "",
                                  first: null,
                                  last: null,
                                  kept: [],
                                  servers: Array.map(
                                    Array.filter(servers, () => servers.length === 1),
                                    ({ id }) => id,
                                  ),
                                },
                              },
                              onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
                              view: (form) => RangeInputs(h, words, texts, form, servers, back),
                            }),
                    },
                  }),
                ),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide([ListIpRanges.layer, ListRangedServers.layer, AddIpRange.layer]));
