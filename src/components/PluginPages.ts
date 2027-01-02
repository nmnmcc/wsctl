/**
 * What plugins bring to the pages: some of their own, and sections on the pages of records. They say what there is and
 * what can be done with it, and it is drawn here of the parts that all pages are made of.
 */
import { Array, Option, Redacted, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Query, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { RecordId, type Related } from "#domain/Matter";
import { blankSettings, ModuleName, ModuleSettings } from "#domain/Modules";
import {
  type HolderKind,
  mostPluginRows,
  type PageCell,
  PluginContent,
  PluginDeed,
  PluginDeedDone,
  PluginDeedOrder,
  PluginPage,
  PluginPageName,
  PluginPart,
} from "#domain/PluginPages";
import { isNumeric } from "#domain/Reports";
import { pageAt, type SiteView } from "#domain/Site";
import { pageCellText } from "#localization/Cells";

import * as Action from "./Action.ts";
import { Copyable } from "./Copyable.ts";
import { changing, known } from "./Everything.ts";
import { Failure } from "./Failure.ts";
import * as Fields from "./Fields.ts";
import * as Form from "./Form.ts";
import { Close, Front } from "./Front.ts";
import { isNowhere, Loaded } from "./Loaded.ts";
import { Missing } from "./Missing.ts";
import { brought, ModuleFields } from "./ModuleFields.ts";
import { Opening } from "./Opening.ts";
import { Page } from "./Page.ts";
import { Head, Part } from "./Record.ts";
import { Rights } from "./Rights.ts";
import { Empty, Facts, Notice } from "./Show.ts";
import { Finish } from "./Submission.ts";
import { type Column, Table } from "./Table.ts";
import { type Wording, Words } from "./Words.ts";

/** What is asked of a plugin: one of its pages, or a section on the page of a record. */
const Asked = { page: PluginPageName, about: Schema.NullOr(RecordId) };

/** Each side asks its own part of the API. */
export class ReadPluginPage extends Query.Service<ReadPluginPage>()("ReadPluginPage", {
  ...known,
  args: Asked,
  success: PluginContent,
  error: Failure,
  // The plugin may ask another system, for which no page waits.
  server: false,
}) {}

const Subject = Schema.Struct({ ...Asked, deed: ModuleName, row: PluginDeedOrder.fields.row });

export class DoPluginDeed extends Command.Service<DoPluginDeed>()("DoPluginDeed", {
  ...changing,
  args: { ...Subject.fields, settings: ModuleSettings },
  success: PluginDeedDone,
  error: Failure,
}) {}

const DeedButton = Action.make("PluginDeed", Subject, {
  command: DoPluginDeed,
  args: (subject) => ({ ...subject, settings: {} }),
});

const Sheet = Form.about("PluginDeedSheet", Subject, {
  input: Schema.Struct(Struct.pick(PluginDeedOrder.fields, ["settings"])),
  command: DoPluginDeed,
  args: ({ settings }, subject) => ({ ...subject, settings }),
});

/** A record as a plugin names it. */
export type NamedRecord = Related & { readonly name: string };

/** What the address of a page calls the form of a plugin that is in front of it. */
export const inFront = "plugin";

/** Where the installation is, which can be below a path of its host. A plugin names a page of it without that. */
const Here = Schema.Struct({ url: Schema.String });

const Done = Schema.toType(PluginDeedDone);
const Message = UiSchema.TaggedEnum({ Sent: { done: Done } });

/** What is filled in for something, and what the plugin answers once. */
const DeedForm = Html.component({
  name: "PluginDeedForm",
  props: Schema.Struct({ subject: Subject, deed: PluginDeed, back: Schema.String, site: Here }),
  /** It is gone once the form is closed. */
  model: Schema.Struct({ done: Schema.NullOr(Done) }),
  message: Message,
  reads: { words: Words },
})
  .make({
    init: () => ({ done: null }),
    update: {
      Sent: ($, { done }) =>
        done.secret === null && done.link === null
          ? $.run(Close.make({ name: inFront }).pipe(Command.asNoop))
          : { done },
    },
    view: (h, { done }) => {
      const { words } = h.reads;
      const { back, deed, site, subject } = h.props;
      const label = words.translate(deed.label);
      if (done !== null) {
        const called = deed.answers === null ? label : words.translate(deed.answers.label);
        return h.div
          .class("stack")
          .children(
            Facts(h, [
              [
                called,
                done.secret === null
                  ? done.link !== null && h.a.attr("href", pageAt(site, done.link)).children(done.link)
                  : Copyable(h, { key: "secret", props: { text: Redacted.value(done.secret), about: called } }),
              ],
            ]),
            Finish(h, words, back, null),
          );
      }
      const inputs = brought(words, deed.fields);
      return Sheet(h, {
        props: {
          subject,
          initial: { settings: blankSettings(inputs) },
          success: words.messages.common.carriedOut(label),
        },
        onEmit: { Sent: ({ result }) => Message.Sent({ done: result }) },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          return fields.form(
            deed.hint !== null && h.p(words.translate(deed.hint)),
            ModuleFields(h, fields, fields.cell("settings"), { inputs }),
            fields.finish(label, back, deed.isGrave ? "bad" : "main"),
          );
        },
      });
    },
  })
  .pipe(Component.provide(Close.layer));

/** Whether something is filled in or answered, for which there is a form in front of the page. */
const hasForm = ({ answers, fields }: PluginDeed): boolean => answers !== null || Array.isReadonlyArrayNonEmpty(fields);

type Row = Extract<PluginPart, { readonly _tag: "Table" }>["rows"][number];

/** Where something of a plugin stands, and what is in front of it. */
export const Placed = Schema.Struct({
  page: PluginPage,
  /** The record on whose page it is a section. */
  about: Asked.about,
  /** The address of the page. */
  at: Schema.String,
  /** The form that is open, as the address says it. */
  front: Schema.optional(Schema.String),
});
type Placed = typeof Placed.Type;

/** What to ask for it. */
export const askedFor = ({ about, page: { name } }: Placed) => ({ page: name, about });

/** The address of a page with such a form in front of it, or without one. */
const withFront = (at: string, front: string | null): string => {
  const { pathname, searchParams } = new URL(at, "https://here.invalid");
  if (front === null) searchParams.delete(inFront);
  else searchParams.set(inFront, front);
  return searchParams.size === 0 ? pathname : `${pathname}?${searchParams}`;
};

/** Who looks, and where a record leads that a plugin names. */
interface Reader {
  readonly rights: { readonly looksOnly: boolean };
  readonly words: Wording;
  readonly site: typeof Here.Type;
  readonly hrefOf: (record: NamedRecord) => string | null;
}

/** Draws what a plugin says, and what can be done there. */
const draw = <M>(
  h: Html.H<M>,
  { hrefOf, site, words }: Reader,
  { about, at, front, page }: Placed,
  { deeds, offered, parts }: PluginContent,
) => {
  const { format, messages, translate } = words;
  const written = (cell: PageCell) => pageCellText(cell, words, words.naming.modules);
  const shown = (cell: PageCell) => {
    const text = written(cell);
    const href =
      cell._tag === "Link"
        ? pageAt(site, cell.value.address)
        : cell._tag === "Record" && cell.value.about !== null
          ? hrefOf({ ...cell.value.about, name: text })
          : null;
    return href === null ? text : h.a.attr("href", href).children(text);
  };

  const subjectOf = (deed: PluginDeed, row: string | null) => ({ page: page.name, about, deed: deed.name, row });
  const keyOf = (deed: PluginDeed, row: string | null) => `${page.name}/${deed.name}/${row ?? ""}`;
  /** What can be done with a row, or with the whole. */
  const controls = (names: ReadonlyArray<ModuleName>, row: { readonly id: string; readonly name: string } | null) =>
    Array.map(
      Array.filter(deeds, ({ name }) => Array.contains(names, name)),
      (deed) => {
        const label = translate(deed.label);
        const key = keyOf(deed, row?.id ?? null);
        const look = row === null ? "side" : "text";
        const consequence = deed.hint === null ? {} : { consequence: translate(deed.hint) };
        return hasForm(deed)
          ? Opening(h, {
              key,
              props: { label, look, href: withFront(at, key), ...(row === null ? {} : { about: row.name }) },
            })
          : DeedButton(h, {
              key,
              props: {
                subject: subjectOf(deed, row?.id ?? null),
                label,
                look,
                ...(row === null ? {} : { object: row.name }),
                ...(deed.isGrave || deed.hint !== null
                  ? { doubt: { question: label, ...consequence, isHarmless: !deed.isGrave } }
                  : {}),
              },
            });
      },
    );

  const rowName = ({ cells, id }: Row) =>
    Option.match(Array.head(cells), { onNone: () => id, onSome: (cell) => written(cell) || id });

  /** What a part is called. In a section, the name of that stands above the names of its parts. */
  const headed = ({ title }: { readonly title: PluginPage["title"] | null }) =>
    title !== null && (page.on === null ? h.h2(translate(title)) : h.h3(translate(title)));

  const drawn = (part: PluginPart) =>
    PluginPart.match(part, {
      Notice: ({ look, text }) => Notice(h, look, h.div.class("written").children(translate(text))),
      Text: (said) =>
        h.section.class("stack").children(headed(said), h.p.class("written").children(translate(said.text))),
      Facts: (said) =>
        h.section.class("stack").children(
          headed(said),
          Facts(
            h,
            Array.map(said.facts, ({ label, value }) => [translate(label), shown(value)] as const),
          ),
        ),
      Table: (said) => {
        const { columns, isComplete, rows, title } = said;
        const canAct = Array.some(rows, (row) => Array.isReadonlyArrayNonEmpty(row.deeds));
        // Without a title, a table has the ground of its own only.
        return (title === null ? h.div : h.section).class("stack").children(
          headed(said),
          Table(h, words, {
            rows,
            key: ({ id }) => id,
            empty: { text: messages.pluginPages.empty, add: null },
            // So many are compared side by side, also where there is no room for all of them at once.
            ...(columns.length > 7 ? { moved: translate(title ?? page.title) } : {}),
            columns: [
              ...Array.map(columns, ({ kind, label }, index): Column<Row, ReturnType<typeof shown> | string> => ({
                name: translate(label),
                isNumber: isNumeric(kind),
                cell: ({ cells }) => Option.match(Array.get(cells, index), { onNone: () => "", onSome: shown }),
              })),
              ...(canAct
                ? [
                    {
                      name: null,
                      cell: (row: Row) =>
                        h.div.class("row").children(...controls(row.deeds, { id: row.id, name: rowName(row) })),
                    },
                  ]
                : []),
            ],
          }),
          !isComplete && h.p.class("faint small").children(messages.pluginPages.first(format.number(mostPluginRows))),
        );
      },
    });

  /** All for which there can be a form, by what the address calls it. */
  const forms = Array.flatMap(deeds, (deed) =>
    hasForm(deed)
      ? [
          ...(Array.contains(offered, deed.name) ? [{ deed, row: null }] : []),
          ...Array.flatMap(parts, (part) =>
            part._tag === "Table"
              ? Array.map(
                  Array.filter(part.rows, (row) => Array.contains(row.deeds, deed.name)),
                  ({ id }) => ({ deed, row: id }),
                )
              : [],
          ),
        ]
      : [],
  );
  const open = Option.getOrNull(Array.findFirst(forms, ({ deed, row }) => keyOf(deed, row) === front));

  return {
    whole: controls(offered, null),
    parts: Array.isReadonlyArrayEmpty(parts)
      ? [h.div(Empty(h, { text: messages.pluginPages.empty }))]
      : Array.map(parts, (part) => h.div.key(part.name).children(drawn(part))),
    form: Front(h, {
      key: page.name,
      props: { title: open === null ? null : translate(open.deed.label), name: inFront },
      slots: {
        form:
          open === null
            ? null
            : DeedForm(h, {
                key: keyOf(open.deed, open.row),
                props: {
                  subject: subjectOf(open.deed, open.row),
                  deed: open.deed,
                  back: withFront(at, null),
                  site: { url: site.url },
                },
              }),
      },
    }),
  };
};

type Result = AsyncResult.AsyncResult<PluginContent, Failure>;

const isEmpty = ({ offered, parts }: PluginContent): boolean =>
  Array.isReadonlyArrayEmpty(parts) && Array.isReadonlyArrayEmpty(offered);

/** What is drawn of it: what can be done stands beside the title, and what it says below. */
const placedBy = <M>(h: Html.H<M>, reader: Reader, placed: Placed, result: Result) => {
  const of = (content: PluginContent) => draw(h, reader, placed, content);
  const drawn = Option.map(AsyncResult.value(result), of);
  return {
    whole: Option.match(drawn, { onNone: () => [], onSome: Struct.get("whole") }),
    said: Loaded(h, reader.words, result, (content) => h.div.class("stack").children(...of(content).parts)),
    form: Option.match(drawn, { onNone: () => null, onSome: Struct.get("form") }),
  };
};

/** The plugin has said what whoever looks may do. What is usual on the page around it says nothing of that. */
const unbound = ({ rights: { looksOnly } }: Reader) => ({ looksOnly });

/** A section on the page of a record. It is there once its plugin has said something about that. */
const Section = <M>(h: Html.H<M>, reader: Reader, placed: Placed, result: Result) =>
  AsyncResult.isInitial(result) || Option.exists(AsyncResult.value(result), isEmpty)
    ? h.div.attr("hidden", "")
    : Rights(h, {
        props: unbound(reader),
        view: () => {
          const { form, said, whole } = placedBy(h, reader, placed, result);
          const title = reader.words.translate(placed.page.title);
          return Part(h, { title, more: h.div.class("row").children(...whole) }, said, form);
        },
      });

/** A page of its own. Its name is there before the plugin has said anything. */
const Whole = <M>(h: Html.H<M>, reader: Reader, placed: Placed, result: Result) => {
  const { translate } = reader.words;
  const { about, title } = placed.page;
  if (isNowhere(result)) return Missing(h, {});
  return Page(h, {
    props: { title: translate(title), isPrivate: true },
    view: (page) =>
      Rights(h, {
        props: unbound(reader),
        view: () => {
          const { form, said, whole } = placedBy(h, reader, placed, result);
          return h.section
            .class("stack stack-l")
            .children(Head(h, { title: page.title(h.h1), about: translate(about), actions: whole }), said, form);
        },
      }),
  });
};

/** What a plugin has somewhere, as far as it has said it by now. */
export const Brought = <M>(h: Html.H<M>, reader: Reader, placed: Placed, result: Result) =>
  placed.page.on === null ? Whole(h, reader, placed, result) : Section(h, reader, placed, result);

/** The sections that plugins have on the pages of such records. */
export const sectionsOn = (
  { pluginPages }: Pick<SiteView, "pluginPages">,
  kind: HolderKind,
): ReadonlyArray<PluginPage> => Array.filter(pluginPages, ({ on }) => on === kind);

/** The pages that plugins bring. */
export const pagesIn = ({ pluginPages }: Pick<SiteView, "pluginPages">): ReadonlyArray<PluginPage> =>
  Array.filter(pluginPages, ({ on }) => on === null);
