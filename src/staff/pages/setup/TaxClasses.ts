/** The tax classes: what of all that is sold can be taxed otherwise than the rest, with the codes that authorities know it by. */
import { Array, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Editing } from "#components/Editing";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { Part } from "#components/Record";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { TaxClassId } from "#domain/Ids";
import { TaxClassInput } from "#domain/TaxClasses";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";

const group = "setup";

class ListTaxClasses extends UiHttpApi.QueryService<ListTaxClasses>()("staff/ListTaxClasses", {
  ...queries,
  group,
  endpoint: "taxClasses",
}) {}
class AddTaxClass extends UiHttpApi.CommandService<AddTaxClass>()("staff/AddTaxClass", {
  ...commands,
  group,
  endpoint: "addTaxClass",
}) {}
class EditTaxClass extends UiHttpApi.CommandService<EditTaxClass>()("staff/EditTaxClass", {
  ...commands,
  group,
  endpoint: "editTaxClass",
}) {}
class RemoveTaxClass extends UiHttpApi.CommandService<RemoveTaxClass>()("staff/RemoveTaxClass", {
  ...commands,
  group,
  endpoint: "removeTaxClass",
}) {}

const AddForm = Form.make("AddClassForm", {
  input: TaxClassInput,
  command: AddTaxClass,
  args: (payload) => ({ payload }),
});
const EditForm = Form.about("EditClassForm", TaxClassId, {
  input: TaxClassInput,
  command: EditTaxClass,
  args: (payload, id) => ({ params: { id }, payload }),
});
const filled = Form.filled(TaxClassInput);

const Menu = More.make("ClassMenu", TaxClassId, {
  remove: More.doing({
    command: RemoveTaxClass,
    needs: "settings.delete",
    args: (id: TaxClassId) => ({ params: { id } }),
  }),
});

const { TaxRules: address } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({ Saved: {} });

export const TaxClasses = Html.component({
  name: "TaxClasses",
  props: Schema.Struct({
    edit: Schema.optionalKey(Schema.Union([Schema.Literal("new"), TaxClassId])),
    /** Whether a service is asked for the rates of what is of each class. */
    isAsked: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: { classes: { query: ListTaxClasses, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(address.push().pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { catalog, setup, titles } = texts;
      const { classes: own } = setup.taxRules;
      const { format, messages } = words;
      const saved = { Sent: () => Message.Saved() };

      const inputs = (form: Fields.Parts<typeof TaxClassInput.Encoded>) => {
        const fields = Fields.of(h, words, form);
        return fields.form(
          fields.text(fields.cell("name"), { label: setup.name, hint: own.nameHint }),
          fields.text(fields.cell("code"), { label: own.code, hint: own.codeHint }),
          (h.props.isAsked || form.whole.value.serviceCode !== "") &&
            fields.text(fields.cell("serviceCode"), { label: own.serviceCode, hint: own.serviceCodeHint }),
          fields.finish(messages.common.save, StaffRoute.TaxRules.href()),
        );
      };

      return Loaded(h, words, h.queries.classes, (classes) =>
        h.div.children(
          Editing(h, h.props.edit, classes, {
            name: "class",
            adding: {
              title: own.add,
              form: () =>
                AddForm(h, {
                  props: { subject: null, initial: { name: "", code: "", serviceCode: "" } },
                  onEmit: saved,
                  view: inputs,
                }),
            },
            changing: {
              title: own.edit,
              form: (one) =>
                EditForm(h, {
                  props: { subject: one.id, initial: filled(one) },
                  onEmit: saved,
                  view: inputs,
                }),
            },
          }),
          Part(
            h,
            {
              title: own.title,
              more: Opening(h, {
                props: {
                  label: own.add,
                  href: StaffRoute.TaxRules.href({ search: { class: "new" } }),
                  look: "side",
                  icon: "add",
                  needs: "settings.change",
                },
              }),
            },
            Table(h, words, {
              rows: classes,
              key: ({ id }) => id,
              empty: { add: null, text: own.empty },
              columns: [
                {
                  name: setup.name,
                  cell: ({ id, name }) =>
                    h.a.attr("href", StaffRoute.TaxRules.href({ search: { class: id } })).children(name),
                },
                ...(Array.some(classes, ({ code }) => code !== "")
                  ? [{ name: own.code, cell: ({ code }: (typeof classes)[number]) => code }]
                  : []),
                { name: titles.Products, isNumber: true, cell: ({ products }) => format.number(products) },
                { name: titles.Extensions, isNumber: true, cell: ({ extensions }) => format.number(extensions) },
                {
                  name: null,
                  cell: ({ id, name }) =>
                    Menu(h, {
                      key: id,
                      props: {
                        subject: id,
                        about: name,
                        entries: [
                          {
                            name: "remove",
                            label: messages.common.remove,
                            icon: "delete",
                            isBad: true,
                            doubt: { question: catalog.question(name), consequence: own.removal },
                          },
                        ],
                      },
                    }),
                },
              ],
            }),
          ),
        ),
      );
    },
  })
  .pipe(Component.provide([ListTaxClasses.layer, AddTaxClass.layer, EditTaxClass.layer, RemoveTaxClass.layer]));
