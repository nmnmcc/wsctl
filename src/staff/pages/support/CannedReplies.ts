/** The texts that staff insert into their answers: a list with how often each is used, and beside it the one that is open. */
import { Array, Option, Order, pipe, Schema, String, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { SelectField } from "#components/Control";
import { finding } from "#components/Directory";
import * as Fields from "#components/Fields";
import { Enclosures, Files, packing } from "#components/Files";
import { Filter, FilterChoice, FilterText } from "#components/Filter";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Lines } from "#components/Lines";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Panes } from "#components/Panes";
import { languageOptions } from "#components/Profile";
import { Head, Part } from "#components/Record";
import { PatchAddress } from "#components/Searching";
import { Day, Empty, Facts } from "#components/Show";
import { Words } from "#components/Words";
import { CannedReplyId, TicketId } from "#domain/Ids";
import { Language } from "#domain/Language";
import { type Facts as Known, partsOf } from "#domain/Placeholders";
import { CannedFile, CannedReplyEdit, CannedReplyInput, type CannedReplyView, usesDays } from "#domain/Support";
import { Line } from "#domain/Text";
import { find as findText } from "#domain/Translated";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { TextTabs } from "../setup/Drafts.ts";
import { ListCannedReplies, ListPlaceholders, placeholdersIn } from "./Desk.ts";
import { FilledText } from "./ReadyTexts.ts";

const packNew = packing(CannedReplyInput);
const pack = packing(CannedReplyEdit);

class AddCannedReply extends UiHttpApi.CommandService<AddCannedReply>()("staff/AddCannedReply", {
  ...commands,
  group: "desk",
  endpoint: "addCannedReply",
  args: { input: CannedReplyInput, added: Files },
  request: ({ added, input }) => ({ payload: packNew(input, added) }),
}) {}
class EditCannedReply extends UiHttpApi.CommandService<EditCannedReply>()("staff/EditCannedReply", {
  ...commands,
  group: "desk",
  endpoint: "editCannedReply",
  args: { params: Schema.Struct({ id: CannedReplyId }), input: CannedReplyEdit, added: Files },
  request: ({ added, input, params }) => ({ params, payload: pack(input, added) }),
}) {}
class RemoveCannedReply extends UiHttpApi.CommandService<RemoveCannedReply>()("staff/RemoveCannedReply", {
  ...commands,
  group: "desk",
  endpoint: "removeCannedReply",
}) {}
class ListPreviewed extends UiHttpApi.QueryService<ListPreviewed>()("staff/ListPreviewed", {
  ...queries,
  group: "staffTickets",
  endpoint: "list",
}) {}
class GetFacts extends UiHttpApi.QueryService<GetFacts>()("staff/GetFacts", {
  ...queries,
  group: "staffTickets",
  endpoint: "facts",
}) {}

const Written = Schema.Struct({
  ...CannedReplyInput.fields,
  /** A category that there is not yet. */
  newCategory: Schema.NullOr(Line),
  /** Those that it has already. */
  files: Schema.Array(CannedFile),
  enclosures: Enclosures,
});
const AddForm = Form.make("AddForm", {
  input: Written,
  command: AddCannedReply,
  args: ({ category, enclosures, message, name, newCategory }) => ({
    input: { category: newCategory ?? category, message, name },
    added: enclosures.files,
  }),
});
const EditForm = Form.about("EditForm", CannedReplyId, {
  input: Written,
  command: EditCannedReply,
  args: ({ category, enclosures, files, newCategory, ...input }, id) => ({
    params: { id },
    input: { ...input, category: newCategory ?? category, files: Array.map(files, Struct.get("id")) },
    added: enclosures.files,
  }),
  forget: ({ category, enclosures, newCategory, ...values }) => ({
    ...values,
    category: newCategory ?? category,
    newCategory: null,
    enclosures: { ...enclosures, files: [] },
  }),
});
const filled = Form.filled(CannedReplyInput);

/** What stands for one that there is not yet. No category has a line break in it. */
const another = "\n";

const RemoveButton = Action.make("RemoveButton", CannedReplyId, {
  command: RemoveCannedReply,
  needs: "support.delete",
  args: (id) => ({ params: { id } }),
});

/** A text as it reads in a ticket. It follows what somebody writes, as the browser puts the facts in. */
const Previewed = Html.component({
  name: "Previewed",
  props: Schema.Struct({ ticketId: TicketId, text: Schema.String, language: Language }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words },
  queries: { facts: { query: GetFacts, args: ({ props: { ticketId } }) => ({ params: { id: ticketId } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      Loaded(h, h.reads.words, h.queries.facts, (facts: Known) =>
        FilledText(h, partsOf(h.props.text, facts), h.props.language),
      ),
  })
  .pipe(Component.provide([GetFacts.layer]));

const Message = UiSchema.TaggedEnum({
  Added: { id: CannedReplyId },
  Removed: {},
  Picked: { ticket: Schema.String },
});

const { CannedReplies: address } = Router.navigable(StaffRoute);

export const CannedReplies = Html.component({
  name: "CannedReplies",
  props: Schema.Struct({ route: StaffRoute.subset(["CannedReplies"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    replies: { query: ListCannedReplies, args: () => ({}) },
    placeholders: { query: ListPlaceholders, args: () => ({}) },
    tickets: { query: ListPreviewed, args: () => ({ query: {} }) },
  },
})
  .make({
    init: () => null,
    update: {
      Added: ($, { id }) => $.run(address.push({ search: { edit: id } }).pipe(Command.asNoop)),
      Removed: ($) => $.run(address.push({ search: Struct.omit($.props.route.search, ["edit"]) }).pipe(Command.asNoop)),
      Picked: ($, { ticket }) => $.run(PatchAddress.make({ patch: { ticket }, isStep: false }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, house } = words;
      const enclosures = { files: [], limits: visit.site.files.messages };
      const { common } = words.messages;
      const { cannedReplies: own } = texts.support;
      const { search: asked } = h.props.route;
      const { category, edit, language = house, order, search, ticket, written } = asked;
      const at = (next: typeof asked) =>
        StaffRoute.CannedReplies.href({ search: { ...Struct.omit(asked, ["edit", "language"]), ...next } });
      const categories = Array.map(
        pipe(
          Option.getOrElse(AsyncResult.value(h.queries.replies), Array.empty),
          Array.map(Struct.get("category")),
          Array.filter(String.isNonEmpty),
          Array.dedupe,
        ),
        (value) => ({ value, label: value }),
      );
      const placeholders = Option.getOrElse(AsyncResult.value(h.queries.placeholders), Array.empty);
      const tickets = Option.match(AsyncResult.value(h.queries.tickets), {
        onNone: () => [],
        onSome: Struct.get("entries"),
      });

      /** What there is to write, one language at a time. */
      const inputs = (
        form: Fields.Parts<typeof Written.Encoded>,
        open: (language: Language) => { readonly href: string },
      ) => {
        const fields = Fields.of(h, words, form);
        const message = fields.cell("message");
        const whole = form.whole.value;
        const { newCategory } = whole;
        return h.div.class("stack").children(
          h.div.class("columns columns-s").children(
            fields.text(fields.cell("name"), { label: own.name }),
            h.div.class("stack").children(
              fields.optionalSelect(
                {
                  path: "category",
                  value: newCategory !== null ? another : whole.category === "" ? null : whole.category,
                  set: (chosen) =>
                    chosen === another
                      ? { ...whole, newCategory: "" }
                      : { ...whole, category: chosen ?? "", newCategory: null },
                },
                {
                  label: own.category,
                  options: [...categories, { value: another, label: texts.content.categories.add }],
                },
              ),
              newCategory !== null &&
                fields.text(
                  { ...fields.cell("newCategory"), value: newCategory },
                  { label: texts.content.categories.add },
                ),
            ),
          ),
          TextTabs(
            h,
            words,
            texts,
            form,
            { language, open, cells: [message] },
            fields.inLanguage(message, language, {
              label: own.message,
              rows: 8,
              markdown: [placeholdersIn(words, texts, placeholders)],
            }),
          ),
          fields.keptFiles(fields.cell("files")),
          fields.files(fields.cell("enclosures")),
        );
      };

      const Preview = (message: CannedReplyView["message"]) => {
        const shown = Array.findFirst(tickets, ({ id }) => id === ticket).pipe(
          Option.orElse(() => Array.head(tickets)),
        );
        const text = findText(message, [language, house]);
        return (
          Option.isSome(shown) &&
          text !== undefined &&
          Part(
            h,
            { title: own.preview },
            SelectField(h, words, {
              id: h.id("ticket"),
              label: texts.titles.Ticket,
              name: "ticket",
              isRequired: true,
              value: shown.value.id,
              options: Array.map(tickets, ({ id, number, subject }) => ({
                value: id,
                label: `${number} · ${subject}`,
              })),
              onPick: (picked) => Message.Picked({ ticket: picked }),
            }),
            Previewed(h, { props: { ticketId: shown.value.id, ...text } }),
          )
        );
      };

      const Entry = (reply: CannedReplyView) => {
        const { changed, id, name, rewrites, uses } = reply;
        return EditForm(h, {
          key: id,
          props: { subject: id, initial: { ...filled(reply), newCategory: null, files: reply.files, enclosures } },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.sections(
              Part(
                h,
                {
                  title: name,
                  more: h.div.class("row").children(
                    fields.submit(common.save),
                    RemoveButton(h, {
                      props: { subject: id, label: common.remove, doubt: { question: own.question(name) } },
                      onEmit: { Done: () => Message.Removed() },
                    }),
                  ),
                },
                inputs(form, (next) => ({ href: at({ edit: id, language: next }) })),
              ),
              Preview(form.whole.value.message),
              Part(
                h,
                { title: own.usage },
                Facts(h, [
                  [own.used(format.count(usesDays)), format.number(uses)],
                  [own.rewritten, format.number(rewrites)],
                  [
                    own.changed,
                    changed === null
                      ? null
                      : h.div(
                          Day(h, words, format.dayOf(changed.at)),
                          changed.by !== null && h.div.class("faint small").children(changed.by),
                        ),
                  ],
                ]),
              ),
            );
          },
        });
      };

      return Page(h, {
        props: { title: texts.titles.CannedReplies },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                Opening(h, { props: { label: own.add, href: at({ edit: "new" }), look: "side", icon: "add" } }),
              ],
            }),
            Front(h, {
              props: { title: edit === "new" ? own.add : null, name: "edit" },
              slots: {
                form: h.div.children(
                  edit === "new" &&
                    AddForm(h, {
                      props: {
                        subject: null,
                        initial: {
                          category: category ?? "",
                          newCategory: null,
                          name: "",
                          message: {},
                          files: [],
                          enclosures,
                        },
                      },
                      onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
                      view: (form) => {
                        const fields = Fields.of(h, words, form);
                        return fields.form(
                          inputs(form, (next) => ({ href: at({ edit: "new", language: next }) })),
                          fields.finish(common.save, at({})),
                        );
                      },
                    }),
                ),
              },
            }),
            Loaded(h, words, h.queries.replies, (replies) => {
              const fits = finding(search ?? "");
              const shown = pipe(
                replies,
                Array.filter(
                  (reply) =>
                    (category === undefined || reply.category === category) &&
                    (written === undefined || reply.message[written] !== undefined) &&
                    fits(
                      Array.join(
                        [
                          reply.name,
                          reply.category,
                          ...Array.map(Struct.keys(reply.message), (each) => reply.message[each] ?? ""),
                        ],
                        " ",
                      ),
                    ),
                ),
                order === "name"
                  ? Array.sortWith(Struct.get("name"), format.order)
                  : Array.sortWith(Struct.get("uses"), Order.flip(Order.Number)),
              );
              const open = Array.findFirst(shown, ({ id }) => id === edit).pipe(Option.orElse(() => Array.head(shown)));
              return h.div.class("stack").children(
                Filter(
                  h,
                  FilterText({ label: own.search, name: "search", value: search }),
                  FilterChoice({
                    label: own.category,
                    name: "category",
                    value: category,
                    options: categories,
                  }),
                  FilterChoice({
                    label: common.language,
                    name: "written",
                    value: written,
                    options: languageOptions(words.languages),
                  }),
                  FilterChoice({
                    label: common.order.label,
                    name: "order",
                    value: order,
                    options: [{ value: "name", label: own.name }],
                    none: own.usage,
                  }),
                ),
                Array.isReadonlyArrayEmpty(shown)
                  ? Empty(h, { text: Array.isReadonlyArrayEmpty(replies) ? texts.frame.none.replies : common.notFound })
                  : Panes(h, {
                      open: Option.getOrUndefined(Option.map(open, Struct.get("id"))),
                      called: Option.getOrNull(Option.map(open, ({ name }) => name)),
                      isOffered: edit === undefined || edit === "new",
                      back: { label: texts.titles.CannedReplies, href: at({}) },
                      list: () =>
                        Lines(
                          h,
                          texts.titles.CannedReplies,
                          Array.map(shown, (reply) => ({
                            key: reply.id,
                            name: reply.name,
                            about: Array.join(
                              [
                                ...(reply.category === "" ? [] : [reply.category]),
                                own.languages(format.count(Struct.keys(reply.message).length)),
                              ],
                              " · ",
                            ),
                            href: at({ edit: reply.id }),
                            isCurrent: Option.exists(open, ({ id }) => id === reply.id),
                            end: format.number(reply.uses),
                          })),
                        ),
                      entry: Option.getOrNull(Option.map(open, Entry)),
                    }),
              );
            }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListCannedReplies.layer,
      ListPlaceholders.layer,
      ListPreviewed.layer,
      AddCannedReply.layer,
      EditCannedReply.layer,
      RemoveCannedReply.layer,
      PatchAddress.layer,
    ]),
  );
