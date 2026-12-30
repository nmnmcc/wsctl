/** The name servers that are called like a domain itself. */
import { Array, Option, Schema, Struct } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { DomainId } from "#domain/Ids";
import { HostName } from "#domain/Text";
import { hostBelow, HostInput, HostLabel } from "#domain/Zone";

import * as Action from "../Action.ts";
import { Button } from "../Button.ts";
import * as Fields from "../Fields.ts";
import * as Form from "../Form.ts";
import { Loaded } from "../Loaded.ts";
import { Part } from "../Record.ts";
import { asked, told } from "../RegistrarClient.ts";
import { Table } from "../Table.ts";
import { Words } from "../Words.ts";

class GetHosts extends UiHttpApi.QueryService<GetHosts>()("registrar/GetHosts", { ...asked, endpoint: "hosts" }) {}
class SetHost extends UiHttpApi.CommandService<SetHost>()("registrar/SetHost", { ...told, endpoint: "setHost" }) {}
class RemoveHost extends UiHttpApi.CommandService<RemoveHost>()("registrar/RemoveHost", {
  ...told,
  endpoint: "removeHost",
}) {}

const HostForm = Form.about("HostForm", DomainId, {
  input: HostInput,
  command: SetHost,
  needs: "services.commands",
  args: (payload, id) => ({ params: { id }, payload }),
  isOnceOnly: true,
});
/** Where the registrar has no list, people say which one is to be deleted. */
const RemovalForm = Form.about("HostRemovalForm", DomainId, {
  input: Schema.Struct({ label: HostLabel }),
  command: RemoveHost,
  needs: "services.commands",
  args: ({ label }, id) => ({ params: { id, label } }),
  isOnceOnly: true,
});
const RemoveButton = Action.make("RemoveHostButton", Schema.Struct({ id: DomainId, label: HostLabel }), {
  command: RemoveHost,
  needs: "services.commands",
  args: (params) => ({ params }),
});

const Message = UiSchema.TaggedEnum({
  /** One of the list gets other addresses. */
  Chosen: { label: HostLabel },
  Left: {},
});

export const Hosts = Html.component({
  name: "DomainHosts",
  props: Schema.Struct({
    id: DomainId,
    name: HostName,
    /** Whether they are what the page is there for, or stand below something else. */
    isMain: Schema.Boolean,
    /** Where a list of domains is that use a name server, whose name comes behind it, for whoever can see one. */
    listAt: Schema.NullOr(Schema.String),
  }),
  model: Schema.Struct({ edited: Schema.NullOr(HostLabel) }),
  message: Message,
  reads: { words: Words },
  queries: { hosts: { query: GetHosts, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => ({ edited: null }),
    update: {
      Chosen: (_, { label }) => ({ edited: label }),
      Left: () => ({ edited: null }),
    },
    view: (h, { edited }) => {
      const { words } = h.reads;
      const { id, isMain, listAt, name } = h.props;
      const look = isMain ? "main" : "side";
      const { common, registry } = words.messages;
      const own = registry.hosts;
      const domain = words.format.host(name);

      return Loaded(h, words, h.queries.hosts, ({ hosts }) => {
        const known = Option.getOrNull(Array.findFirst(hosts ?? [], ({ label }) => label === edited));
        return h.div.class("beside").children(
          hosts === null
            ? Part(
                h,
                { title: own.removal },
                RemovalForm(h, {
                  props: { subject: id, initial: { label: "" }, success: own.removed },
                  view: (form) => {
                    const fields = Fields.of(h, words, form);
                    return fields.form(
                      h.p(own.noList),
                      fields.text(fields.cell("label"), { label: own.name, unit: `.${domain}` }),
                      fields.submit(common.remove, look),
                    );
                  },
                }),
              )
            : Part(
                h,
                { title: registry.part.hosts },
                Table(h, words, {
                  rows: hosts,
                  key: ({ label }) => label,
                  empty: { text: own.none, add: null },
                  columns: [
                    { name: own.name, cell: ({ label }) => h.code(`${label}.${domain}`) },
                    {
                      name: own.addresses,
                      cell: ({ addresses }) =>
                        h.div.children(
                          ...Array.map(addresses, (address) => h.div.key(address).children(h.code(address))),
                        ),
                    },
                    {
                      name: own.domains,
                      isNumber: true,
                      cell: ({ domains, label }) =>
                        listAt === null || domains === 0
                          ? words.format.number(domains)
                          : h.a
                              .attr("href", `${listAt}${encodeURIComponent(hostBelow(label, name))}`)
                              .children(words.format.number(domains)),
                    },
                    {
                      name: null,
                      cell: ({ domains, label }) =>
                        h.div.class("actions").children(
                          Button(h, { label: common.edit, look: "text", onPress: Message.Chosen({ label }) }).attr(
                            "aria-label",
                            common.about(common.edit, `${label}.${domain}`),
                          ),
                          RemoveButton(h, {
                            key: label,
                            props: {
                              subject: { id, label },
                              label: common.remove,
                              look: "text",
                              // They could not be reached any more.
                              isOff: domains > 0,
                              doubt: { question: own.question(`${label}.${domain}`), consequence: own.consequence },
                            },
                          }),
                        ),
                    },
                  ],
                }),
              ),
          Part(
            h,
            { title: known === null ? own.add : `${known.label}.${domain}` },
            HostForm(h, {
              key: known === null ? "new" : `edit ${known.label}`,
              props: {
                subject: id,
                initial: known === null ? { label: "", addresses: [] } : Struct.pick(known, ["addresses", "label"]),
                success: own.saved,
              },
              onEmit: { Sent: () => Message.Left() },
              view: (form) => {
                const fields = Fields.of(h, words, form);
                return fields.form(
                  known === null &&
                    fields.text(fields.cell("label"), { label: own.name, hint: own.labelHint, unit: `.${domain}` }),
                  fields.lines(fields.cell("addresses"), { label: own.addressLines, hint: own.addressHint }),
                  known === null
                    ? fields.submit(common.add, look)
                    : h.div
                        .class("row")
                        .children(
                          fields.submit(common.save, look),
                          Button(h, { label: common.cancel, onPress: Message.Left() }),
                        ),
                );
              },
            }),
          ),
        );
      });
    },
  })
  .pipe(Component.provide([GetHosts.layer, SetHost.layer, RemoveHost.layer]));
