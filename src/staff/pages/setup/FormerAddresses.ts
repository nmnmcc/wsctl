/** The addresses that pages had in other systems, and where they lead here. */
import { Array, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Editing, Heading } from "#components/Editing";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { AddressedKind, FormerTarget } from "#domain/FormerAddresses";
import { FormerAddressId } from "#domain/Ids";
import { FormerAddressInput } from "#domain/Imports";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";

class ListFormerAddresses extends UiHttpApi.QueryService<ListFormerAddresses>()("staff/ListFormerAddresses", {
  ...queries,
  group: "imports",
  endpoint: "formerAddresses",
}) {}
class AddFormerAddress extends UiHttpApi.CommandService<AddFormerAddress>()("staff/AddFormerAddress", {
  ...commands,
  group: "imports",
  endpoint: "addFormerAddress",
}) {}
class EditFormerAddress extends UiHttpApi.CommandService<EditFormerAddress>()("staff/EditFormerAddress", {
  ...commands,
  group: "imports",
  endpoint: "editFormerAddress",
}) {}
class RemoveFormerAddress extends UiHttpApi.CommandService<RemoveFormerAddress>()("staff/RemoveFormerAddress", {
  ...commands,
  group: "imports",
  endpoint: "removeFormerAddress",
}) {}

const AddForm = Form.make("AddForm", {
  input: FormerAddressInput,
  command: AddFormerAddress,
  args: (payload) => ({ payload }),
});
const EditForm = Form.about("EditForm", FormerAddressId, {
  input: FormerAddressInput,
  command: EditFormerAddress,
  args: (payload, id) => ({ params: { id }, payload }),
});
const filled = Form.filled(FormerAddressInput);

const RemoveButton = Action.make("RemoveButton", FormerAddressId, {
  command: RemoveFormerAddress,
  args: (id) => ({ params: { id } }),
});

const Message = UiSchema.TaggedEnum({ Saved: {} });

const { FormerAddresses: address } = Router.navigable(StaffRoute);

/** Stands beside the kinds of records in the choice of where an address leads. */
const fixed = "page";

const targetOf = (chosen: AddressedKind | typeof fixed): typeof FormerTarget.Encoded =>
  chosen === fixed ? { _tag: "Page", page: "" } : { _tag: "Record", kind: chosen };

export const FormerAddresses = Html.component({
  name: "FormerAddresses",
  props: Schema.Struct({ route: StaffRoute.subset(["FormerAddresses"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: { addresses: { query: ListFormerAddresses, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(address.push().pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { common } = words.messages;
      const { imports, titles } = texts;
      const own = imports.links;

      const inputs = (fields: Fields.Fields<typeof Message.Type, typeof FormerAddressInput.Encoded>) => {
        const to = fields.cell("to");
        const { value } = to;
        return fields.form(
          fields.text(fields.cell("source"), { label: imports.source, hint: imports.sourceHint }),
          fields.text(fields.cell("from"), { label: own.from, hint: own.fromHint }),
          fields.select(
            {
              path: to.path,
              value: value._tag === "Page" ? fixed : value.kind,
              set: (chosen: AddressedKind | typeof fixed) => to.set(targetOf(chosen)),
            },
            {
              label: own.to,
              options: [
                ...Array.map(AddressedKind.literals, (kind) => ({ value: kind, label: imports.file[kind] })),
                { value: fixed, label: own.fixed },
              ],
            },
          ),
          value._tag === "Page" && fields.text(Form.at({ ...to, value }, "page"), { label: own.page }),
          fields.finish(common.save, address.href()),
        );
      };

      const add = { label: own.add, href: address.href({ search: { edit: "new" } }) };
      return Page(h, {
        props: { title: titles.FormerAddresses },
        view: (page) =>
          h.section.class("stack").children(
            Heading(h, page.title(h.h1), add),
            Loaded(h, words, h.queries.addresses, (addresses) =>
              h.div.class("stack").children(
                Editing(h, h.props.route.search.edit, addresses, {
                  adding: {
                    title: own.add,
                    form: () =>
                      AddForm(h, {
                        props: {
                          subject: null,
                          // Most belong to the same system as the ones that are there.
                          initial: { source: addresses[0]?.source ?? "", from: "", to: targetOf("invoices") },
                        },
                        onEmit: { Sent: () => Message.Saved() },
                        view: (form) => inputs(Fields.of(h, words, form)),
                      }),
                  },
                  changing: {
                    title: own.edit,
                    form: (one) =>
                      EditForm(h, {
                        props: { subject: one.id, initial: filled(one) },
                        onEmit: { Sent: () => Message.Saved() },
                        view: (form) => inputs(Fields.of(h, words, form)),
                      }),
                  },
                }),
                Table(h, words, {
                  rows: addresses,
                  key: ({ id }) => id,
                  empty: { text: texts.frame.none.formerAddresses, add },
                  columns: [
                    {
                      name: own.from,
                      cell: ({ from, id }) =>
                        h.a.attr("href", address.href({ search: { edit: id } })).children(h.code.children(from)),
                    },
                    {
                      name: own.to,
                      cell: ({ to }) =>
                        FormerTarget.match(to, {
                          Record: ({ kind }) => imports.file[kind],
                          Page: ({ page: path }) => path,
                        }),
                    },
                    { name: imports.source, cell: ({ source }) => source },
                    {
                      name: null,
                      cell: ({ from, id }) =>
                        RemoveButton(h, {
                          key: id,
                          props: {
                            subject: id,
                            label: common.remove,
                            object: from,
                            look: "text",
                            doubt: { question: texts.catalog.question(from), consequence: own.consequence },
                          },
                        }),
                    },
                  ],
                }),
              ),
            ),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListFormerAddresses.layer,
      AddFormerAddress.layer,
      EditFormerAddress.layer,
      RemoveFormerAddress.layer,
    ]),
  );
