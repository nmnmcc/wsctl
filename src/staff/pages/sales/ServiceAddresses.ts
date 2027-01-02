/** The IP addresses of the operator that a service has or had. Where the operator gives out none, nothing of it is shown. */
import { Array, Option, Order, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Close, Front } from "#components/Front";
import { Opening } from "#components/Opening";
import { Part } from "#components/Record";
import { Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { IpAssignmentId, ServerId, ServiceId } from "#domain/Ids";
import { IpAssignmentInput } from "#domain/IpRanges";
import { writtenAs } from "#domain/Network";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const group = "staffServices";

class ListServiceIps extends UiHttpApi.QueryService<ListServiceIps>()("staff/ListServiceIps", {
  ...queries,
  group,
  endpoint: "ipAssignments",
}) {}
class ListRangesToGive extends UiHttpApi.QueryService<ListRangesToGive>()("staff/ListRangesToGive", {
  ...queries,
  group: "setup",
  endpoint: "ipRanges",
}) {}
class GiveIpAddress extends UiHttpApi.CommandService<GiveIpAddress>()("staff/GiveIpAddress", {
  ...commands,
  group,
  endpoint: "giveIpAddress",
}) {}
class WithdrawIpAddress extends UiHttpApi.CommandService<WithdrawIpAddress>()("staff/WithdrawIpAddress", {
  ...commands,
  group,
  endpoint: "withdrawIpAddress",
}) {}

const needs = "services.change";
const GiveForm = Form.about("GiveIpForm", ServiceId, {
  input: IpAssignmentInput,
  command: GiveIpAddress,
  args: (payload, id) => ({ params: { id }, payload }),
});
const WithdrawButton = Action.make("WithdrawIpButton", Schema.Struct({ id: ServiceId, assignment: IpAssignmentId }), {
  command: WithdrawIpAddress,
  needs,
  args: (params) => ({ params }),
});

const Message = UiSchema.TaggedEnum({ Given: {} });

export const ServiceAddresses = Html.component({
  name: "ServiceAddresses",
  props: Schema.Struct({
    id: ServiceId,
    serverId: Schema.NullOr(ServerId),
    /** Whether it can get one, as long as it has not ended and is on a server. */
    isOpen: Schema.Boolean,
    /** Whether the form for that is open. */
    isGiving: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    found: { query: ListServiceIps, args: ({ props: { id } }) => ({ query: { serviceId: id } }) },
    ranges: {
      query: ListRangesToGive,
      args: ({ reads: { visit } }) => (visit.may(needs) && visit.may("settings") ? {} : undefined),
    },
  },
})
  .make({
    init: () => null,
    update: { Given: ($) => $.run(Close.make({ name: "form" }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const own = texts.setup.ipRanges;
      const { id, isGiving, isOpen, serverId } = h.props;
      const entries = Option.match(AsyncResult.value(h.queries.found), {
        onNone: () => [],
        onSome: (found) => found.entries,
      });
      const all = Option.getOrElse(AsyncResult.value(h.queries.ranges), () => []);
      // Those for its server are likely meant.
      const ranges = Array.sortWith(
        all,
        ({ servers }) => serverId === null || !Array.contains(servers, serverId),
        Order.Boolean,
      );
      const [likely] = ranges;
      // What is on no server may still have one from when it was something else.
      if (Array.isReadonlyArrayEmpty(entries) && (likely === undefined || !isOpen)) return h.div();
      const back = StaffRoute.Service.href({ params: { id } });
      return h.div.class("as-is").children(
        Part(
          h,
          {
            title: own.addresses,
            more:
              isOpen &&
              likely !== undefined &&
              Opening(h, {
                props: {
                  label: own.give,
                  href: StaffRoute.Service.href({ params: { id }, search: { form: "address" } }),
                  look: "side",
                  icon: "add",
                  needs,
                },
              }),
          },
          Table(h, words, {
            rows: entries,
            key: (entry) => entry.id,
            empty: { text: own.none, add: null },
            columns: [
              { name: own.any, cell: ({ ip }) => ip },
              { name: texts.titles.IpRange, cell: ({ range }) => range?.name ?? null },
              { name: own.since, isShort: true, cell: ({ givenAt }) => Recent(h, words, givenAt) },
              {
                name: own.until,
                isShort: true,
                cell: ({ returnedAt }) => (returnedAt === null ? own.current : Recent(h, words, returnedAt)),
              },
              {
                name: null,
                cell: ({ id: assignment, ip, returnedAt }) =>
                  returnedAt === null &&
                  WithdrawButton(h, {
                    key: assignment,
                    props: {
                      subject: { id, assignment },
                      label: own.withdraw,
                      look: "text",
                      object: ip,
                      doubt: { question: own.withdrawDoubt(ip), consequence: own.withdrawNote },
                    },
                  }),
              },
            ],
          }),
        ),
        Front(h, {
          key: "address",
          props: { name: "form", title: isGiving && isOpen && likely !== undefined ? own.give : null },
          slots: {
            form:
              !isGiving || !isOpen || likely === undefined
                ? null
                : GiveForm(h, {
                    props: { subject: id, initial: { rangeId: likely.id, ip: null } },
                    onEmit: { Sent: () => Message.Given() },
                    view: (form) => {
                      const fields = Fields.of(h, words, form);
                      return fields.form(
                        fields.select(fields.cell("rangeId"), {
                          label: texts.titles.IpRange,
                          options: Array.map(ranges, ({ id: value, name, network }) => ({
                            value,
                            label: words.messages.common.about(name, writtenAs(network)),
                          })),
                        }),
                        fields.optionalText(fields.cell("ip"), { label: own.any, hint: own.anyHint }),
                        fields.finish(own.give, back),
                      );
                    },
                  }),
          },
        }),
      );
    },
  })
  .pipe(
    Component.provide([
      ListServiceIps.layer,
      ListRangesToGive.layer,
      GiveIpAddress.layer,
      WithdrawIpAddress.layer,
      Close.layer,
    ]),
  );
