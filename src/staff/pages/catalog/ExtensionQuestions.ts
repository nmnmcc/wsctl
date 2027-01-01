/** What whoever orders a domain with an extension is asked beside their contacts: by its registrar, and by the operator. */
import { Array, Match, Option, pipe, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Heading } from "#components/Editing";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import * as Order from "#components/Order";
import { Page } from "#components/Page";
import { Table } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import { FieldKey, keyOf, longest } from "#domain/CustomFields";
import type { Language } from "#domain/Language";
import { abilitiesIn, type RegistrarName } from "#domain/Modules";
import { SoundQuestions } from "#domain/Questions";
import { ExtensionQuestionsInput, OwnFields, type RegistryField } from "#domain/RegistryFields";
import { Extension } from "#domain/Text";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { choicesIn, choicesTable, Kept, TestValue } from "../setup/FieldForm.ts";
import { ListExtensions } from "./Parts.ts";

class GetExtensionQuestions extends UiHttpApi.QueryService<GetExtensionQuestions>()("staff/GetExtensionQuestions", {
  ...queries,
  group: "catalog",
  endpoint: "extensionQuestions",
}) {}
class AskForExtension extends UiHttpApi.CommandService<AskForExtension>()("staff/AskForExtension", {
  ...commands,
  group: "catalog",
  endpoint: "askForExtension",
}) {}

const QuestionsForm = Form.about("QuestionsForm", Extension, {
  input: SoundQuestions,
  command: AskForExtension,
  args: (payload, extension) => ({ params: { extension }, payload }),
});

/** All questions of the operator for an extension, as whatever changes one of them sends all. */
const Asked = Schema.Struct({ extension: Extension, questions: OwnFields });

const RemoveQuestion = Action.make("RemoveQuestion", Schema.Struct({ ...Asked.fields, key: FieldKey }), {
  command: AskForExtension,
  args: ({ extension, key, questions }) => ({
    params: { extension },
    payload: { questions: Array.filter(questions, (question) => question.key !== key) },
  }),
  backTo: ({ extension }) => StaffRoute.ExtensionQuestions.href({ params: { extension } }),
});

/** The place of a question among those of the operator. */
const QuestionOrder = Order.make(
  "QuestionOrder",
  { id: FieldKey, about: Asked },
  {
    command: AskForExtension,
    args: (keys, { extension, questions }) => ({
      params: { extension },
      payload: {
        questions: Array.getSomes(
          Array.map(keys, (key) => Array.findFirst(questions, (question) => question.key === key)),
        ),
      },
    }),
  },
);

type Values = typeof ExtensionQuestionsInput.Encoded;
type Question = Values["questions"][number];
type Kind = Question["shape"]["_tag"];
type Required = Question["required"];

/** What another question can depend on. */
type Other = Pick<Question, "key" | "name"> & { readonly shape: Exclude<Question["shape"], { readonly _tag: "Tick" }> };

const kinds: ReadonlyArray<Kind> = ["Line", "Choice", "Tick", "Country"];

const reshaped = (kind: Kind): Question["shape"] =>
  Match.value(kind).pipe(
    Match.withReturnType<Question["shape"]>(),
    Match.when("Line", () => ({ _tag: "Line", most: 100, pattern: null })),
    Match.when("Choice", () => ({ _tag: "Choice", choices: [{ value: "", text: {} }] })),
    Match.when("Tick", () => ({ _tag: "Tick", yes: "1", no: null })),
    Match.when("Country", () => ({ _tag: "Country" })),
    Match.exhaustive,
  );

const blank: Question = {
  key: "",
  name: {},
  description: {},
  shape: reshaped("Line"),
  required: "always",
  isChangeable: false,
  parameter: null,
};

const filled = Form.filled(ExtensionQuestionsInput);

const Message = UiSchema.TaggedEnum({ Saved: {} });

const { ExtensionQuestions: address } = Router.navigable(StaffRoute);

/** When a question has to be answered: never, always, or as soon as another one has some answer. */
const requiredInputs = <M>(
  h: Html.H<M>,
  words: Wording,
  { catalog, setup }: StaffTexts,
  form: Fields.Parts<Values>,
  required: Form.Cell<Required, Values>,
  /** What it can depend on. A box that is ticked is no text that one could name. */
  others: ReadonlyArray<Other>,
) => {
  const own = catalog.extensions.questions;
  const fields = Fields.of(h, words, form);
  const { value } = required;
  const condition = typeof value === "string" ? null : value;
  const first = Option.getOrNull(Array.head(others));
  const answers =
    condition === null ? null : Form.at({ path: required.path, value: condition, set: required.set }, "is");
  const other = Option.getOrNull(Array.findFirst(others, ({ key }) => key === condition?.when));
  return [
    fields.select<"always" | "depending" | "never">(
      {
        path: `${required.path}._tag`,
        value: typeof value === "string" ? value : "depending",
        set: (next) => required.set(next !== "depending" ? next : { when: first?.key ?? "", is: [] }),
      },
      {
        label: setup.customFields.required,
        options: [
          { value: "always", label: words.messages.common.yes },
          { value: "never", label: words.messages.common.no },
          ...(first === null && condition === null ? [] : [{ value: "depending" as const, label: own.depending }]),
        ],
      },
    ),
    condition !== null &&
      fields.select<string>(
        {
          path: `${required.path}.when`,
          value: condition.when,
          set: (when) => required.set({ when, is: [] }),
        },
        {
          label: own.other,
          options: Array.map(others, ({ key, name }) => ({ value: key, label: words.translate(name) })),
        },
      ),
    answers !== null &&
      (other?.shape._tag === "Choice"
        ? fields.checks(answers, {
            label: own.answers,
            options: Array.map(other.shape.choices, (choice) => ({
              value: choice.value,
              label: words.translate(choice.text),
            })),
          })
        : fields.lines(answers, { label: own.answers, hint: own.answersHint })),
  ] as const;
};

/** The form of one question, which sends the others as they are. */
const questionInputs = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  form: Fields.Parts<Values>,
  question: Form.Cell<Question, Values>,
  {
    asked,
    isNew,
    language,
    open,
    registrar,
  }: {
    /** What the registrar asks. */
    readonly asked: ReadonlyArray<RegistryField>;
    readonly isNew: boolean;
    readonly language: Language;
    readonly open: (language: Language) => string;
    readonly registrar: RegistrarName | null;
  },
) => {
  const own = texts.catalog.extensions.questions;
  const { customFields: usual } = texts.setup;
  const { house, naming } = words;
  const fields = Fields.of(h, words, form);
  const { value } = question;
  const { shape } = value;
  const at = `${question.path}.shape`;
  const name = Form.at(question, "name");
  const reshape = (next: Question["shape"]) => question.set({ ...value, shape: next });
  const isTold = Array.contains(abilitiesIn(naming.modules, registrar) ?? [], "parameters");
  const others = Array.flatMap(
    [...asked, ...form.whole.value.questions],
    ({ key, name: called, shape: answer }): ReadonlyArray<Other> =>
      key === value.key || answer._tag === "Tick" ? [] : [{ key, name: called, shape: answer }],
  );
  return [
    h.div.class("form-pairs").children(
      h.div.class("stack").children(
        fields.translated(
          {
            ...name,
            // The key follows the name until someone changes it.
            set: (next) =>
              question.set({
                ...value,
                name: next,
                key: isNew && value.key === keyOf(name.value[house] ?? "") ? keyOf(next[house] ?? "") : value.key,
              }),
          },
          { label: usual.name },
        ),
        isNew
          ? fields.text(Form.at(question, "key"), { label: usual.key, hint: usual.keyHint })
          : Kept(h, words, { id: form.id("key"), label: usual.key, value: value.key }),
        fields.select(
          { path: `${at}._tag`, value: shape._tag, set: (kind) => reshape(reshaped(kind)) },
          { label: usual.kind, options: Array.map(kinds, (kind) => ({ value: kind, label: usual.kinds[kind] })) },
        ),
        shape._tag === "Line" &&
          fields.integer(
            { path: `${at}.most`, value: shape.most, set: (most) => reshape({ ...shape, most }) },
            { label: usual.most, hint: usual.mostHint(words.format.number(longest)) },
          ),
        shape._tag === "Line" &&
          fields.optionalText(
            { path: `${at}.pattern`, value: shape.pattern, set: (pattern) => reshape({ ...shape, pattern }) },
            { label: usual.pattern, hint: usual.patternHint },
          ),
        shape._tag === "Line" &&
          shape.pattern !== null &&
          TestValue(h, { props: { id: form.id("test"), label: usual.test, shape } }),
        fields.translated(Form.at(question, "description"), { label: usual.description, rows: 2 }),
        ...requiredInputs(h, words, texts, form, Form.at(question, "required"), others),
      ),
    ),
    choicesTable(h, words, texts, form, choicesIn({ path: at, value: shape, set: reshape }), { language, open }),
    h.div.class("form-pairs").children(
      h.div.class("stack").children(
        // A registrar that takes no more than wsctl knows is not told of it, and staff read the answer.
        isTold &&
          fields.optionalText(Form.at(question, "parameter"), { label: own.parameter, hint: own.parameterHint }),
        isTold &&
          value.parameter !== null &&
          shape._tag === "Tick" &&
          fields.text(
            { path: `${at}.yes`, value: shape.yes, set: (yes) => reshape({ ...shape, yes }) },
            { label: own.yes },
          ),
        isTold &&
          value.parameter !== null &&
          shape._tag === "Tick" &&
          fields.optionalText(
            { path: `${at}.no`, value: shape.no, set: (no) => reshape({ ...shape, no }) },
            { label: own.no, hint: own.noHint },
          ),
        fields.checkbox(Form.at(question, "isChangeable"), { label: own.changeable }),
      ),
    ),
  ] as const;
};

export const ExtensionQuestions = Html.component({
  name: "ExtensionQuestions",
  props: Schema.Struct({ route: StaffRoute.subset(["ExtensionQuestions"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    found: { query: GetExtensionQuestions, args: ({ props: { route } }) => ({ params: route.params }) },
    listed: { query: ListExtensions, args: () => ({ query: {} }) },
  },
})
  .make({
    init: () => null,
    update: {
      Saved: ($) => $.run(address.push({ params: $.props.route.params, search: {} }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { params, search } = h.props.route;
      const { extension } = params;
      const own = texts.catalog.extensions.questions;
      const { customFields: usual } = texts.setup;
      const { common } = words.messages;
      const at = (next: typeof search) => StaffRoute.ExtensionQuestions.href({ params, search: next });
      const { found, listed } = h.queries;
      return LoadedPage(
        h,
        words,
        AsyncResult.all({ found, listed }),
        ({ found: { asked, questions }, listed: all }) => {
          const registrar = pipe(
            Array.findFirst(all, (one) => one.extension === extension),
            Option.match({ onNone: () => null, onSome: Struct.get("registrar") }),
          );
          const isNew = search.form === "new";
          const opened = isNew
            ? Option.some(questions.length)
            : Array.findFirstIndex(questions, ({ key }) => key === search.question);
          const language = search.language ?? words.house;
          const initial = filled({ questions });
          const placed = Array.map(asked, (field) => ({
            field,
            own: Option.getOrNull(Array.findFirst(questions, ({ key }) => key === field.key)),
          }));
          const rows = [
            ...placed,
            ...pipe(
              questions,
              Array.filter(({ key }) => !Array.some(asked, (field) => field.key === key)),
              Array.map((question) => ({ field: question, own: question })),
            ),
          ];
          const nameOf = (key: string): string =>
            pipe(
              Array.findFirst(rows, ({ field }) => field.key === key),
              Option.match({
                onNone: () => key,
                onSome: ({ field, own: question }) => words.translate((question ?? field).name),
              }),
            );
          const requiredOf = ({ required }: Pick<RegistryField, "required">): string =>
            required === "always"
              ? common.yes
              : required === "never"
                ? common.no
                : own.dependsOn(nameOf(required.when));

          return Page(h, {
            props: { title: texts.titles.ExtensionQuestions },
            view: (page) =>
              h.section.class("stack").children(
                Heading(
                  h,
                  page.title(h.h1),
                  { label: own.add, href: at({ form: "new" }) },
                  words.format.host(extension),
                ),
                Front(h, {
                  props: {
                    title: isNew ? own.add : Option.isSome(opened) ? own.edit : null,
                    name: isNew ? "form" : "question",
                  },
                  slots: {
                    form: h.div.key(isNew ? "new" : (search.question ?? "none")).children(
                      Option.match(opened, {
                        onNone: () => null,
                        onSome: (index) =>
                          QuestionsForm(h, {
                            props: {
                              subject: extension,
                              initial: isNew ? { questions: [...initial.questions, blank] } : initial,
                            },
                            onEmit: { Sent: () => Message.Saved() },
                            view: (form) => {
                              const fields = Fields.of(h, words, form);
                              const entry = Array.get(Form.entriesOf(fields.cell("questions")), index);
                              return fields.sections(
                                ...Option.match(entry, {
                                  onNone: () => [],
                                  onSome: (question) =>
                                    questionInputs(h, words, texts, form, question, {
                                      asked,
                                      isNew,
                                      language,
                                      open: (next) => at({ ...search, language: next }),
                                      registrar,
                                    }),
                                }),
                                fields.finish(
                                  common.save,
                                  at({}),
                                  undefined,
                                  search.question !== undefined &&
                                    RemoveQuestion(h, {
                                      props: {
                                        subject: { extension, questions, key: search.question },
                                        label: common.remove,
                                        look: "text",
                                        doubt: {
                                          question: own.remove(nameOf(search.question)),
                                          consequence: own.removal,
                                        },
                                      },
                                    }),
                                ),
                              );
                            },
                          }),
                      }),
                    ),
                  },
                }),
                Table(h, words, {
                  rows,
                  key: ({ field }) => field.key,
                  empty: { text: own.none, add: null },
                  columns: [
                    {
                      name: usual.name,
                      room: 14,
                      cell: ({ field, own: question }) =>
                        h.div.children(
                          question === null
                            ? words.translate(field.name)
                            : h.a.attr("href", at({ question: question.key })).children(words.translate(question.name)),
                          h.div.class("faint small").children(h.code(field.key)),
                        ),
                    },
                    {
                      name: own.by,
                      cell: ({ own: question }) =>
                        question !== null || registrar === null
                          ? visit.site.companyName
                          : moduleName(registrar, words.naming),
                    },
                    {
                      name: usual.kind,
                      isShort: true,
                      cell: ({ field, own: question }) => usual.kinds[(question ?? field).shape._tag],
                    },
                    { name: usual.required, cell: ({ field, own: question }) => requiredOf(question ?? field) },
                    {
                      name: own.parameter,
                      cell: ({ own: question }) =>
                        question === null || question.parameter === null ? null : h.code(question.parameter),
                    },
                    ...(questions.length > 1
                      ? [
                          {
                            name: null,
                            cell: ({ own: question }: (typeof rows)[number]) =>
                              question !== null &&
                              QuestionOrder(h, {
                                key: question.key,
                                props: {
                                  id: question.key,
                                  about: { extension, questions },
                                  all: Array.map(questions, Struct.get("key")),
                                  label: words.translate(question.name),
                                },
                              }),
                          },
                        ]
                      : []),
                  ],
                }),
              ),
          });
        },
      );
    },
  })
  .pipe(Component.provide([GetExtensionQuestions.layer, AskForExtension.layer, ListExtensions.layer]));
