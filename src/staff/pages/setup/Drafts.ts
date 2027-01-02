/** What a mail says: a tab for each language, and within it the mail to write and beside it how it arrives. */
import { Array, Option, Predicate, Record, Schema, String, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { UiHttpApi, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { explain } from "#components/Failure";
import type { Fields, Parts } from "#components/Fields";
import * as Form from "#components/Form";
import { Icon } from "#components/Icon";
import { Loaded } from "#components/Loaded";
import { Notice, scrolled } from "#components/Show";
import { Views } from "#components/Views";
import { type Wording, Words } from "#components/Words";
import { endonymOf, inOrder, Language } from "#domain/Language";
import type { Draft } from "#domain/Message";
import { Attempt, numbers, variableIn, variablesOf } from "#domain/Templates";
import { type InEach, languagesOf } from "#domain/Translated";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { MailHtml } from "../logs/MailParts.ts";
import { type Insertable, MarkedField } from "./MarkedField.ts";
import { RecordSheet } from "./RecordSheet.ts";

class PreviewTemplate extends UiHttpApi.QueryService<PreviewTemplate>()("staff/PreviewTemplate", {
  ...queries,
  group: "mailTemplates",
  endpoint: "preview",
}) {}
class TestTemplate extends UiHttpApi.CommandService<TestTemplate>()("staff/TestTemplate", {
  ...commands,
  group: "mailTemplates",
  endpoint: "sendTest",
}) {}

class ListSpecimens extends UiHttpApi.QueryService<ListSpecimens>()("staff/ListSpecimens", {
  ...queries,
  group: "mailTemplates",
  endpoint: "specimens",
}) {}
class GetKnown extends UiHttpApi.QueryService<GetKnown>()("staff/GetKnown", {
  ...queries,
  group: "mailTemplates",
  endpoint: "known",
}) {}

/** Pages with such fields provide this. */
export const draftLayers = [PreviewTemplate.layer, TestTemplate.layer, ListSpecimens.layer, GetKnown.layer] as const;

const TestButton = Action.make("TestButton", Attempt, {
  command: TestTemplate,
  args: (payload) => ({ payload }),
});

/** As mail programs show it with or without HTML, or as a list of mails does. */
const Look = Schema.Literals(["html", "text", "inbox"]);

const Preview = Html.component({
  name: "Preview",
  /** Without one, there is nothing yet that could arrive. */
  props: Schema.Struct({ attempt: Schema.NullOr(Attempt) }),
  model: Schema.Struct({ look: Look }),
  message: UiSchema.TaggedEnum({ Opened: { look: Look } }),
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    rendition: {
      query: PreviewTemplate,
      args: ({ props: { attempt } }) => (attempt === null ? undefined : { payload: attempt }),
      debounce: "400 millis",
    },
  },
}).make({
  init: () => ({ look: "html" as const }),
  update: { Opened: (_, { look }) => ({ look }) },
  view: (h, { look }) => {
    const { texts, visit, words } = h.reads;
    const { rendition } = h.queries;
    const { mails: own } = texts.setup;
    const { attempt } = h.props;
    const arrived = (language: Language) =>
      Option.match(AsyncResult.error(rendition), {
        // Why it cannot be read counts more than what it was before.
        onSome: (failure) => Notice(h, "bad", explain(failure, words)),
        onNone: () =>
          Loaded(h, words, rendition, ({ html, preview, subject, text }) => {
            const looks = {
              html: () => MailHtml(h, own.preview, html),
              text: () =>
                h.pre
                  .class("mail-text")
                  .attrs({ ...scrolled(own.looks.text), lang: language })
                  .children(text),
              inbox: () =>
                h.div
                  .class("mail-inbox")
                  .attr("lang", language)
                  .children(h.strong(visit.site.companyName), h.span(subject), h.span.class("faint").children(preview)),
            };
            return looks[look]();
          }),
      });
    return h.div.class("stack").children(
      Views(
        h,
        own.preview,
        Array.map(Look.literals, (each) => ({
          label: own.looks[each],
          isCurrent: each === look,
          onPress: { _tag: "Opened" as const, look: each },
        })),
      ),
      h.div
        .class(look === "html" && "mail-frame")
        .children(attempt === null ? h.p.class("faint small").children(own.previewWaits) : arrived(attempt.language)),
    );
  },
});

/** With which facts words are tried, and what they could say with these. */
const Trying = Html.component({
  name: "Trying",
  props: Schema.Struct({ purpose: Attempt.fields.purpose, language: Language }),
  model: Schema.Struct({ specimen: Attempt.fields.specimen }),
  message: UiSchema.TaggedEnum({ Chosen: { specimen: Attempt.fields.specimen } }),
  reads: { visit: Visit },
  queries: {
    specimens: {
      query: ListSpecimens,
      args: ({ props: { purpose }, reads: { visit } }) => (visit.may("customers") ? { query: { purpose } } : undefined),
    },
    known: {
      query: GetKnown,
      args: ({ model: { specimen }, props: { language, purpose } }) => ({
        query: { purpose, language, ...(specimen === null ? {} : { specimen }) },
      }),
    },
  },
}).make({
  init: () => ({ specimen: null }),
  update: { Chosen: (_, { specimen }) => ({ specimen }) },
  parts: (p, { specimen }) => {
    const specimens = Option.getOrElse(AsyncResult.value(p.queries.specimens), () => []);
    return {
      specimen,
      specimens,
      known: Option.getOrElse(AsyncResult.value(p.queries.known), () => []),
      choice: p.part("select", (b) =>
        b.value(specimen ?? "sample").on("change", ({ value }) => ({
          _tag: "Chosen" as const,
          specimen: Option.getOrNull(
            Option.map(
              Array.findFirst(specimens, ({ id }) => id === value),
              ({ id }) => id,
            ),
          ),
        })),
      ),
    };
  },
});

/** What a new mail begins with. */
export const blankDraft = { subject: "", body: "{{greeting}}\n\n\n\n{{signature}}" };

const read = Schema.decodeOption(Attempt);

/** What a variable is called on the page, with the number in which it is there if it is not in every one. */
const shortOf = ({ inNumber, short }: StaffTexts["setup"]["mails"], name: string): string => {
  const variable = variableIn(name);
  const called = Option.getOrElse(Record.get<string, string>(short, variable), () => variable);
  return Option.match(
    Array.findFirst(numbers, (number) => name === `${number}.${variable}`),
    { onNone: () => called, onSome: (number) => inNumber[number](called) },
  );
};

/** Custom fields come below the rest, and so does what is only there in a number. */
const isBelow = ({ name }: Insertable): boolean => String.includes(".")(name);

/** What the sheet of a record calls its parts. */
const sheetLabels = [
  "addValue",
  "address",
  "buttonText",
  "ownButton",
  "always",
  "button",
  "ifGiven",
  "insert",
  "shown",
  "subject",
  "text",
  "textAbove",
  "title",
  "value",
  "valueName",
  "values",
] as const;

/**
 * The languages of a mail. A dot marks those in which the operator has written
 * something. If something is wrong, only that is marked.
 */
export const LanguageTabs = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  words: Wording,
  {
    language,
    open,
    written,
    writtenLabel,
    isWrong = () => false,
    wrongLabel = "",
    changed = [],
    changedLabel = "",
  }: {
    readonly language: Language;
    readonly written: ReadonlyArray<Language>;
    readonly writtenLabel: string;
    /** What is wrong in a language that is not open would not be seen otherwise. */
    readonly isWrong?: (language: Language) => boolean;
    readonly wrongLabel?: string;
    /** In which readers do not find yet what is kept. */
    readonly changed?: ReadonlyArray<Language>;
    readonly changedLabel?: string;
    /** An address opens a language for those as well who may not change anything, as a button in their form does nothing. */
    readonly open: (language: Language) => { readonly href: string } | { readonly onPress: M };
  },
  ...panel: C
) => {
  const languages = inOrder([...words.languages, ...written]);
  const wrong = Array.filter(languages, (each) => each !== language && isWrong(each));
  return h.div.class("stack").children(
    Views(
      h,
      words.messages.common.language,
      Array.map(languages, (value) => ({
        label: endonymOf(value),
        mark: Array.contains(wrong, value)
          ? { icon: "warning" as const, label: wrongLabel }
          : !Array.isReadonlyArrayEmpty(wrong)
            ? undefined
            : Array.contains(changed, value)
              ? { icon: "edit" as const, label: changedLabel }
              : Array.contains(written, value)
                ? { icon: "check" as const, label: writtenLabel }
                : undefined,
        isCurrent: value === language,
        ...open(value),
      })),
    ),
    h.div
      .key(language)
      .attrs({ role: "group", "aria-label": endonymOf(language) })
      .children(...panel),
  );
};

/** The same above a table that has a text in every language in each of some cells. */
export const TextTabs = <M, Whole extends object, C extends View.Children<M>>(
  h: Html.H<M>,
  words: Wording,
  { catalog: { products }, setup: { ownTemplates: own } }: StaffTexts,
  form: Parts<Whole>,
  {
    cells,
    ...tabs
  }: {
    readonly language: Language;
    readonly open: (language: Language) => { readonly href: string };
    readonly changed?: ReadonlyArray<Language>;
    readonly cells: ReadonlyArray<Pick<Form.Cell<InEach<string>, Whole>, "path" | "value">>;
  },
  ...panel: C
) =>
  LanguageTabs(
    h,
    words,
    {
      ...tabs,
      written: Array.flatMap(cells, ({ value }) => languagesOf(value)),
      writtenLabel: own.hasText,
      isWrong: (each) => Array.some(cells, ({ path }) => form.problem(`${path}.${each}`) !== undefined),
      wrongLabel: own.incomplete,
      changedLabel: products.unpublishedChanges,
    },
    ...panel,
  );

export const DraftFields = <M, Whole extends object>(
  h: Html.H<M>,
  texts: StaffTexts,
  words: Wording,
  fields: Fields<M, Whole>,
  draft: Form.Cell<typeof Draft.Encoded, Whole>,
  {
    language,
    purpose,
    record,
  }: {
    readonly language: Language;
    readonly purpose: Attempt["purpose"];
    /** A mail of wsctl is a record, whose button says something if it leads to a page. Staff write any other as a letter. */
    readonly record?: { readonly button: string | null };
  },
) => {
  const { mails: own } = texts.setup;
  const variables = variablesOf(purpose);
  return Trying(h, {
    key: language,
    props: { purpose, language },
    view: ({ choice, known, specimen, specimens }) => {
      const attempt = read({ purpose, language, draft: draft.value, specimen });
      const told = Array.map(known, ({ label, name, value }) => ({
        name,
        label: label === null ? shortOf(own, name) : words.translate(label),
        value,
      }));
      const below = Array.filter(told, isBelow);
      const usual = Array.filter(told, Predicate.not(isBelow));
      // Who may not change the mail inserts nothing. What only this mail says comes last, and is looked for first.
      const insertable = fields.maySend ? Array.appendAll(Array.reverse(usual), below) : [];
      return h.div.class("beside mail-beside").children(
        h.div.class("stack").children(
          fields.drawn(draft, (within, tell, sayOf) => {
            const [subjectCell, bodyCell] = [Form.at(draft, "subject"), Form.at(draft, "body")];
            const [subject, body] = [sayOf("subject"), sayOf("body")];
            if (record !== undefined) {
              return RecordSheet(within, {
                props: {
                  draft: draft.value,
                  insertable,
                  variables,
                  language,
                  labels: Struct.pick(own, sheetLabels),
                  paths: { subject: subjectCell.path, body: bodyCell.path },
                  button: record.button,
                  problems: { subject: subject.problem, body: body.problem },
                  maySend: fields.maySend,
                },
                onEmit: { Changed: ({ draft: next }) => tell(draft.set(next)) },
              });
            }
            const marked = { insert: own.insert, insertable, language, variables };
            return within.div.class("stack").children(
              MarkedField(within, {
                key: "subject",
                props: {
                  ...marked,
                  id: subjectCell.path,
                  label: own.subject,
                  isRequired: subject.isRequired,
                  problem: subject.problem ?? undefined,
                  value: subjectCell.value,
                },
                onEmit: { Changed: ({ text }) => tell(subjectCell.set(text)) },
              }),
              MarkedField(within, {
                key: "body",
                props: {
                  ...marked,
                  id: bodyCell.path,
                  label: own.text,
                  isRequired: body.isRequired,
                  problem: body.problem ?? undefined,
                  rows: 14,
                  value: bodyCell.value,
                },
                onEmit: { Changed: ({ text }) => tell(bodyCell.set(text)) },
              }),
            );
          }),
          record === undefined &&
            Array.contains(variables, "domain") &&
            h.p.class("faint small").children(own.variablesHint),
          Array.contains(variables, "serviceFields") && h.p.class("faint small").children(own.serviceFieldsHint),
        ),
        h.section.class("stack").children(
          h.div.class("row-apart").children(
            h.h2(own.preview),
            Option.match(attempt, {
              onNone: () => null,
              onSome: (tried) =>
                TestButton(h, { props: { subject: tried, label: own.test, look: "text", success: own.tested } }),
            }),
          ),
          Array.isReadonlyArrayNonEmpty(specimens)
            ? h.div
                .class("box")
                .children(
                  choice(h.select.attr("aria-label", own.previewWith)).children(
                    h.option.key("sample").attr("value", "sample").children(own.previewHint),
                    ...Array.map(specimens, ({ customer, id, subject }) =>
                      h.option.key(id).attr("value", id).children(`${customer} · ${subject}`),
                    ),
                  ),
                  Icon(h, "down"),
                )
            : h.p.class("faint small").children(own.previewHint),
          Preview(h, { props: { attempt: Option.getOrNull(attempt) } }),
        ),
      );
    },
  });
};
