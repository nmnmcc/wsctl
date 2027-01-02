/**
 * Takes over what another system knows. The files say what they are by their names, and are tried as often as somebody
 * likes: whatever nobody here knows then stands in the plan, to be told what it means. What is done in earnest in the end
 * is what was tried last.
 */
import {
  Array,
  Effect,
  Equal,
  identity,
  Match,
  Number,
  Option,
  pipe,
  Predicate,
  Result,
  Schema,
  String,
  Tuple,
} from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import * as Action from "#components/Action";
import { OptionalCountryField } from "#components/Address";
import { IconButton, LinkButton } from "#components/Button";
import { BareSelect, SelectField } from "#components/Control";
import { Copyable } from "#components/Copyable";
import * as Fields from "#components/Fields";
import { Files } from "#components/Files";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Icon } from "#components/Icon";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { languageOptions, ZoneField } from "#components/Profile";
import { Head } from "#components/Record";
import { Facts, Status } from "#components/Show";
import { Table } from "#components/Table";
import { told } from "#components/Toasts";
import { type Wording, Words } from "#components/Words";
import { importEnclosures, importMegabytes, ImportOrder } from "#domain/api/Imports";
import { besideFiles } from "#domain/Files";
import { choiceIn, columnsOf, ImportFile, type ImportNames, ImportPlan, ImportReport, neededIn } from "#domain/Imports";
import { movingAddress } from "#domain/Manual";
import { ModuleName } from "#domain/Modules";
import { readingCommand, readingExtras, readingOutput, sampleCommand, type SystemView } from "#domain/Reading";
import { addressIn, type SiteView } from "#domain/Site";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { importColumnText, importWordText } from "#localization/ImportReports";

import { addresses, commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { dayChoices, decimalChoices } from "../../Writing.ts";
import { ImportComparing } from "./ImportComparing.ts";
import {
  addedIn,
  columnsPlace,
  ImportCounts,
  ImportFindings,
  importOutcome,
  ImportStateMark,
  isRefusing,
  telling,
} from "./ImportFindings.ts";
import { freeFor, kindNamed, PlanInput, type PlanValues, withUnknown } from "./ImportPlanning.ts";

const group = "imports";

class ListNames extends UiHttpApi.QueryService<ListNames>()("staff/ListImportNames", {
  ...queries,
  group,
  endpoint: "names",
}) {}

class ListImporters extends UiHttpApi.QueryService<ListImporters>()("staff/ListImporters", {
  ...queries,
  group,
  endpoint: "systems",
}) {}

/** The files of an import, which records each has, and what some of these records are, such as attachments. */
const Chosen = Schema.Struct({ files: Files, kinds: Schema.Array(ImportFile), enclosures: Files });

const encodeOrder = Schema.encodeResult(besideFiles(ImportOrder));

const sending = {
  ...commands,
  group,
  endpoint: "import",
  args: { ...Chosen.fields, order: ImportOrder },
  request: ({ enclosures, files, kinds, order }: typeof Chosen.Type & { readonly order: typeof ImportOrder.Type }) => {
    const form = new FormData();
    form.append("input", Result.getOrThrow(encodeOrder(order)));
    Array.forEach(Array.zip(kinds, files), ([kind, file]) => {
      form.append(kind, file);
    });
    Array.forEach(enclosures, (file) => {
      // A trial asks only which of them are there.
      form.append("files", order.isTrial ? new File([], file.name) : file);
    });
    return { payload: form };
  },
} as const;

class TryImport extends UiHttpApi.CommandService<TryImport>()("staff/TryImport", {
  ...sending,
  invalidates: () => [],
}) {}
class RunImport extends UiHttpApi.CommandService<RunImport>()("staff/RunImport", sending) {}

const PlanForm = Form.about("ImportPlanForm", Chosen, {
  input: PlanInput,
  command: TryImport,
  args: (plan, chosen) => ({ ...chosen, order: { plan, isTrial: true, isPartial: false } }),
});

const RunButton = Action.make(
  "RunImport",
  Schema.Struct({ ...Chosen.fields, plan: ImportPlan, isPartial: Schema.Boolean }),
  {
    command: RunImport,
    args: ({ isPartial, plan, ...chosen }) => ({ ...chosen, order: { plan, isTrial: false, isPartial } }),
  },
);

/** The plan that lies beside the files that the command line writes. */
class ReadPlan extends Command.Service<ReadPlan>()("staff/ReadImportPlan", {
  args: { files: Files },
  success: Schema.Option(ImportPlan),
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ files }) =>
      Effect.forEach(files, (file) => Effect.promise(() => file.text())).pipe(
        Effect.map((texts) =>
          pipe(Array.head(texts), Option.flatMap(Schema.decodeUnknownOption(Schema.fromJsonString(ImportPlan)))),
        ),
      ),
    ),
  );
}

const Message = UiSchema.TaggedEnum({
  Added: { files: Files },
  Removed: { index: Schema.Int },
  Enclosed: { files: Files },
  EnclosuresRemoved: {},
  /** Somebody says which records a file has. */
  Named: { index: Schema.Int, kind: ImportFile },
  /** Somebody says where the records are, or that nothing reads it. */
  Chosen: { system: Schema.NullOr(ModuleName) },
  /** Somebody wants to know what a file can have. */
  Described: { file: ImportFile },
  PlanRead: { name: Schema.String, plan: Schema.Option(ImportPlan) },
  Tried: { chosen: Chosen, values: Schema.toEncoded(PlanInput), report: ImportReport },
  Run: { report: ImportReport },
});

const Model = Schema.Struct({
  files: Files,
  /** Which records each file has, or null as long as neither its name nor anybody says so. */
  kinds: Schema.Array(Schema.NullOr(ImportFile)),
  enclosures: Files,
  plan: Schema.NullOr(Schema.Struct({ name: Schema.String, isWrong: Schema.Boolean })),
  initial: Schema.toEncoded(PlanInput),
  /** What was tried last, as the form has it since, and what came of it. */
  tried: Schema.NullOr(
    Schema.Struct({
      chosen: Chosen,
      values: Schema.toEncoded(PlanInput),
      plan: ImportPlan,
      report: ImportReport,
    }),
  ),
});

/** What comes as a file beside the line that says what it is. */
const enclosing: ReadonlyArray<ImportFile> = ["downloads", "attachments"];

const blank: PlanValues = {
  source: "",
  days: "ymd",
  decimal: ".",
  timeZone: null,
  columns: [],
  values: [],
  same: [],
  addresses: [],
  readOn: null,
};

const filled = Form.filled(PlanInput);
const read = Schema.decodeResult(PlanInput);

const isPlan = ({ name }: File): boolean => pipe(name, String.toLowerCase, String.endsWith(".json"));

const dropping: Html.DropTargetOptions = { accepts: ["Files"], dropEffect: "copy", preventDefault: "always" };

const { Imports: address, NewImport: self } = Router.navigable(StaffRoute);

/** What a value of the files means here: one of what its column can have, or whatever somebody writes. */
const Meaning = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  names: ImportNames,
  fields: Fields.Fields<M, PlanValues>,
  entry: Form.Cell<PlanValues["values"][number], PlanValues>,
) => {
  const { imports: own } = texts;
  const { column, file, there } = entry.value;
  const here = Form.at(entry, "here");
  const choosing = (options: ReadonlyArray<{ readonly value: string; readonly label: string }>) =>
    fields.optionalSelect(here, { label: there, none: own.unassigned, options });
  const all = (some: ReadonlyArray<string>, labelOf: (value: string) => string = identity) =>
    choosing(Array.map(some, (value) => ({ value, label: labelOf(value) })));
  return Option.match(choiceIn(file, column), {
    onNone: () => fields.optionalText(here, { label: there }),
    onSome: Match.valueTags({
      Words: ({ words: some }) => all(some, (word) => importWordText(file, column, word, words.messages, texts)),
      Named: ({ what }) => all(names[what]),
      Language: () => choosing(languageOptions(words.languages)),
      Country: () => OptionalCountryField(h, words, fields, here, { label: there, none: own.unassigned }),
    }),
  });
};

/** What each file can have, and a file to go on from. */
const Columns = (
  h: Html.H<typeof Message.Type>,
  words: Wording,
  texts: StaffTexts,
  site: SiteView,
  shown: ImportFile,
) => {
  const own = texts.imports;
  const needed = neededIn(shown);
  return h.div.class("stack").children(
    SelectField(h, words, {
      id: h.id("columns-of"),
      name: "columns-of",
      label: own.contents,
      isRequired: true,
      value: shown,
      options: Array.map(ImportFile.literals, (value) => ({ value, label: own.file[value] })),
      onPick: (file) => Message.Described({ file }),
    }),
    h.div.class("row").children(
      LinkButton(h, {
        label: own.sample,
        icon: "download",
        look: "side",
        href: addressIn(site, addresses.imports.sample({ params: { file: shown } })),
      }).attrs({ rel: "external", download: "" }),
    ),
    Table(h, words, {
      rows: columnsOf(shown),
      empty: { add: null },
      key: (column) => column,
      columns: [
        { name: own.column, cell: (column) => own.columnNames[column] },
        { name: own.here, cell: (column) => h.code(column) },
        { name: null, cell: (column) => Array.contains(needed, column) && own.needed },
      ],
    }),
  );
};

/** Where the records are, and the command that reads them there. */
const Reading = (
  h: Html.H<typeof Message.Type>,
  words: Wording,
  { frame, imports: own }: StaffTexts,
  systems: ReadonlyArray<SystemView>,
  name: ModuleName | undefined,
) => {
  const { common } = words.messages;
  const system = Option.getOrNull(Array.findFirst(systems, (one) => one.name === name));
  const command = system === null ? sampleCommand : readingCommand(system, words.translate);
  const href = system?.manual?.href ?? movingAddress;
  return h.section.class("card stack").children(
    SelectField<typeof Message.Type, string>(h, words, {
      id: h.id("system"),
      name: "system",
      label: own.system,
      hint: system === null ? undefined : words.translate(system.about),
      isRequired: true,
      value: system?.name ?? "",
      options: [
        { value: "", label: own.csv },
        ...Array.map(systems, ({ label, name: value }) => ({ value, label: words.translate(label) })),
      ],
      onPick: (picked) =>
        Message.Chosen({
          system: Option.getOrNull(
            Option.map(
              Array.findFirst(systems, (one) => one.name === picked),
              (one) => one.name,
            ),
          ),
        }),
    }),
    h.div.class("row-apart").children(
      h.h2(own.commandLine),
      Copyable(h, {
        key: command,
        props: { text: command, label: common.copy, look: "side", about: own.commandLine },
      }),
    ),
    h.pre.attrs({ tabindex: "0", translate: "no" }).children(command),
    Facts(h, [
      ...Array.map(system === null ? [] : readingExtras(system), ({ field: { hint, label }, way }) =>
        Tuple.make(
          Array.join([words.translate(label), common.optional], " "),
          h.span.children(h.code(way), hint !== null && ` ${words.translate(hint)}`),
        ),
      ),
      [own.output, h.code(words.format.list(readingOutput))],
    ]),
    h.p(h.a.attrs({ href, rel: "external" }).children(frame.manual)),
  );
};

export const NewImport = Html.component({
  name: "NewImport",
  props: Schema.Struct({ route: StaffRoute.subset(["NewImport"]) }),
  model: Model,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    names: { query: ListNames, args: () => ({}) },
    systems: { query: ListImporters, args: () => ({}) },
  },
})
  .make({
    init: () => ({ files: [], kinds: [], enclosures: [], plan: null, initial: blank, tried: null }),
    update: {
      Added: ($, { files }) => {
        const { model } = $;
        const tables = Array.filter(files, (file) => !isPlan(file));
        const next = $.set({
          ...model,
          files: [...model.files, ...tables],
          kinds: Array.reduce(tables, model.kinds, (kinds, { name }) => [...kinds, kindNamed(name, kinds)]),
        });
        return Option.match(Array.findLast(files, isPlan), {
          onNone: () => next,
          onSome: (file) =>
            next.run(
              ReadPlan.make({ files: [file] }).pipe(Command.map((plan) => Message.PlanRead({ name: file.name, plan }))),
            ),
        });
      },
      Removed: ({ model }, { index }) => ({
        ...model,
        files: Array.remove(model.files, index),
        kinds: Array.remove(model.kinds, index),
      }),
      // Of two with the same name, the one that was chosen last is meant.
      Enclosed: ({ model }, { files }) => ({
        ...model,
        enclosures: [
          ...Array.filter(model.enclosures, ({ name }) => !Array.some(files, (file) => file.name === name)),
          ...files,
        ],
      }),
      EnclosuresRemoved: ({ model }) => ({ ...model, enclosures: [] }),
      Named: ({ model }, { index, kind }) => ({
        ...model,
        kinds: Array.map(model.kinds, (other, position) => (position === index ? kind : other)),
      }),
      Chosen: ($, { system }) =>
        $.run(self.replace({ search: system === null ? {} : { system } }).pipe(Command.asNoop)),
      Described: ($, { file }) =>
        $.run(self.replace({ search: { ...$.props.route.search, columns: file } }).pipe(Command.asNoop)),
      PlanRead: ({ model }, { name, plan }) => ({
        ...model,
        plan: { name, isWrong: Option.isNone(plan) },
        initial: Option.match(plan, { onNone: () => model.initial, onSome: filled }),
      }),
      Tried: ($, { chosen, report, values }) => {
        const initial = withUnknown(values, report);
        // The form has read them just the same before it has sent them.
        const plan = Result.getOrThrow(read(values));
        return $.set({
          ...$.model,
          initial,
          tried: { chosen, values: initial, plan, report: telling(report) },
        }).send(ToastProvider, told(importOutcome($.reads.words, $.reads.texts, report)));
      },
      Run: ($, { report }) => {
        const { model, reads } = $;
        if (report.isDone) {
          return $.run(address.push().pipe(Command.asNoop)).send(ToastProvider, told(reads.texts.imports.done));
        }
        // Something was changed here since it was tried.
        return { ...model, tried: model.tried === null ? null : { ...model.tried, report: telling(report) } };
      },
    },
    view: (h, { enclosures, files, initial, kinds, plan, tried: last }) => {
      const { texts, visit, words } = h.reads;
      const { imports: own, titles } = texts;
      const { format, messages } = words;
      const { common } = messages;
      const { search } = h.props.route;
      const { columns: shown } = search;
      const tables = Array.map(files, (file, index) => ({ file, index, kind: kinds[index] ?? null }));
      const known = Array.filter(kinds, Predicate.isNotNull);
      const isKnown = Array.isReadonlyArrayNonEmpty(files) && known.length === files.length;
      const nameOf = (kind: ImportFile): string =>
        pipe(
          Array.zip(kinds, files),
          Array.findFirst(([other]) => other === kind),
          Option.match({ onNone: () => `${kind}.csv`, onSome: ([, { name }]) => name }),
        );
      const chosen = { files, kinds: known, enclosures };
      const tried = last !== null && Equal.equals(last.chosen, chosen) ? last : null;
      return Page(h, {
        props: { title: titles.NewImport },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                Opening(h, {
                  props: {
                    label: own.columns,
                    href: StaffRoute.NewImport.href({ search: { ...search, columns: ImportFile.literals[0] } }),
                    look: "side",
                  },
                }),
              ],
            }),
            Front(h, {
              props: { title: shown === undefined ? null : own.columns, name: "columns" },
              slots: { form: shown !== undefined && Columns(h, words, texts, visit.site, shown) },
            }),
            Loaded(h, words, h.queries.systems, (systems) => Reading(h, words, texts, systems, search.system)),
            h.section
              .class("card stack")
              .on("drop", ({ files: dropped }) => Message.Added({ files: dropped }), dropping)
              .children(
                h.h2(own.files),
                Array.isReadonlyArrayNonEmpty(files) &&
                  Table(h, words, {
                    rows: tables,
                    empty: { add: null },
                    key: ({ index }) => `${index}`,
                    columns: [
                      {
                        name: own.name,
                        cell: ({ file }) =>
                          h.div
                            .class("row")
                            .children(file.name, h.span.class("faint").children(format.fileSize(file.size))),
                      },
                      {
                        name: own.contents,
                        cell: ({ file, index, kind }) =>
                          h.div.class("cell-field named-contents").children(
                            BareSelect(h, {
                              id: `import-kind-${index}`,
                              label: words.messages.common.about(own.contents, file.name),
                              isRequired: true,
                              blank: common.choose,
                              name: `kind-${index}`,
                              options: Array.map(
                                Array.filter(ImportFile.literals, (one) => one === kind || !Array.contains(kinds, one)),
                                (value) => ({ value, label: own.file[value] }),
                              ),
                              value: kind,
                              onPick: (picked) => Message.Named({ index, kind: picked }),
                            }),
                          ),
                      },
                      {
                        name: null,
                        cell: ({ file, index }) =>
                          IconButton(h, {
                            icon: "close",
                            label: common.files.remove(file.name),
                            onPress: Message.Removed({ index }),
                          }),
                      },
                    ],
                  }),
                Array.isReadonlyArrayNonEmpty(files) && !isKnown && h.p(Status(h, "warn", own.contentsOpen)),
                plan !== null &&
                  h.p
                    .class("row")
                    .children(plan.name, plan.isWrong ? Status(h, "bad", own.planWrong) : Status(h, "good", own.plan)),
                h.div.class("row").children(
                  h.label.class("button").children(
                    Icon(h, "clip"),
                    h.span(common.files.add),
                    h.input
                      .class("unseen")
                      .attrs({
                        type: "file",
                        multiple: "",
                        accept: ".csv,.json",
                        "aria-describedby": "import-files-hint",
                      })
                      .value("")
                      .on("change", ({ files: added }) => Message.Added({ files: added })),
                  ),
                  h.p
                    .class("field-hint")
                    .id("import-files-hint")
                    .children(`CSV · ${common.files.one(format.fileSize(importMegabytes * 2 ** 20))}`),
                ),
              ),
            Array.some(known, (kind) => Array.contains(enclosing, kind)) &&
              h.section
                .class("card stack")
                .on("drop", ({ files: dropped }) => Message.Enclosed({ files: dropped }), dropping)
                .children(
                  h.h2(own.enclosures),
                  Array.isReadonlyArrayNonEmpty(enclosures) &&
                    h.div.class("row").children(
                      own.enclosed(format.count(enclosures.length)),
                      h.span
                        .class("faint")
                        .children(format.fileSize(Number.sumAll(Array.map(enclosures, ({ size }) => size)))),
                      IconButton(h, {
                        icon: "close",
                        label: common.files.remove(own.enclosed(format.count(enclosures.length))),
                        onPress: Message.EnclosuresRemoved(),
                      }),
                    ),
                  h.div.class("row").children(
                    h.label.class("button").children(
                      Icon(h, "clip"),
                      h.span(common.files.add),
                      h.input
                        .class("unseen")
                        .attrs({ type: "file", multiple: "", "aria-describedby": "import-enclosures-hint" })
                        .value("")
                        .on("change", ({ files: added }) => Message.Enclosed({ files: added })),
                    ),
                    h.p
                      .class("field-hint")
                      .id("import-enclosures-hint")
                      .children(
                        own.enclosed(format.count(importEnclosures)),
                        " · ",
                        common.files.one(format.fileSize(importMegabytes * 2 ** 20)),
                      ),
                  ),
                ),
            isKnown &&
              Loaded(h, words, h.queries.names, (names) =>
                PlanForm(h, {
                  props: { subject: chosen, initial, success: null },
                  onEmit: {
                    Sent: ({ about, result, values }) => Message.Tried({ chosen: about, report: result, values }),
                  },
                  view: (form) => {
                    const fields = Fields.of(h, words, form, "rows");
                    const { cell } = fields;
                    const columns = Form.entriesOf(cell("columns"));
                    const values = Form.entriesOf(cell("values"));
                    const same = cell("same");
                    const met = tried?.report.met ?? [];
                    // It is done as it was tried, so whoever has changed the plan since tries it again.
                    const isCurrent = tried !== null && Equal.equals(tried.values, form.whole.value);
                    const isWorth =
                      isCurrent && Array.isReadonlyArrayEmpty(tried.report.faults) && addedIn(tried.report) > 0;
                    const isGuessed = ({ file, here, there }: PlanValues["columns"][number]) =>
                      Array.some(
                        tried?.report.guessed ?? [],
                        (one) => one.file === file && one.column === there && one.here === here,
                      );
                    const sheet = fields.sheet(
                      fields.group(
                        "writing",
                        { label: own.writing },
                        fields.text(cell("source"), { label: own.source, hint: own.sourceHint }),
                        fields.select(cell("days"), {
                          label: own.days,
                          options: dayChoices,
                        }),
                        fields.select(cell("decimal"), {
                          label: own.decimal,
                          options: decimalChoices,
                        }),
                        ZoneField(h, words, fields, cell("timeZone"), {
                          label: texts.profile.own.timeZone,
                          none: own.companyZone,
                        }),
                      ),
                      Array.isReadonlyArrayNonEmpty(columns) &&
                        h.section
                          .class("card stack")
                          .id(columnsPlace)
                          .children(
                            h.h2(own.columns),
                            Table(h, words, {
                              rows: columns,
                              empty: { add: null },
                              key: ({ value: { file, there } }) => `${file} ${there}`,
                              columns: [
                                { name: own.name, cell: ({ value: { file } }) => nameOf(file) },
                                {
                                  name: own.there,
                                  cell: ({ value }) =>
                                    h.div.children(
                                      h.code(value.there),
                                      isGuessed(value) && h.div.class("faint small").children(own.guessed),
                                    ),
                                },
                                {
                                  name: own.here,
                                  cell: (entry) =>
                                    h.div.class("cell-field").children(
                                      fields.optionalSelect(Form.at(entry, "here"), {
                                        label: entry.value.there,
                                        none: own.unread,
                                        options: Array.map(
                                          freeFor(form.whole.value, entry.value, columnsOf(entry.value.file)),
                                          (value) => ({ value, label: own.columnNames[value] }),
                                        ),
                                      }),
                                    ),
                                },
                              ],
                            }),
                          ),
                      Array.isReadonlyArrayNonEmpty(values) &&
                        h.section.class("card stack").children(
                          h.h2(own.values),
                          Table(h, words, {
                            rows: values,
                            empty: { add: null },
                            key: ({ value: { column, file, there } }) => `${file} ${column} ${there}`,
                            columns: [
                              { name: own.name, cell: ({ value: { file } }) => nameOf(file) },
                              { name: own.column, cell: ({ value: { column } }) => importColumnText(column, own) },
                              { name: own.there, cell: ({ value: { there } }) => there },
                              {
                                name: own.here,
                                cell: (entry) =>
                                  h.div.class("cell-field").children(Meaning(h, words, texts, names, fields, entry)),
                              },
                            ],
                          }),
                        ),
                      Array.isReadonlyArrayNonEmpty(met) &&
                        h.section.class("card stack").children(
                          h.h2(own.met),
                          Table(h, words, {
                            rows: met,
                            empty: { add: null },
                            key: ({ id }) => id,
                            columns: [
                              {
                                name: own.there,
                                cell: ({ email, id, name }) => `${own.one.customers(id)} · ${name} · ${email}`,
                              },
                              {
                                name: own.here,
                                cell: ({ here }) =>
                                  h.a
                                    .attr("href", StaffRoute.Customer.href({ params: { id: here.id } }))
                                    .children(here.name),
                              },
                              {
                                name: null,
                                cell: ({ id, isProven }) =>
                                  isProven
                                    ? fields.checkbox(
                                        {
                                          path: `same.${id}`,
                                          value: Array.contains(same.value, id),
                                          set: (isSame) =>
                                            same.set(
                                              isSame
                                                ? [...same.value, id]
                                                : Array.filter(same.value, (other) => other !== id),
                                            ),
                                        },
                                        { label: own.isSame, isSwitch: false },
                                      )
                                    : Status(h, "warn", messages.rule.email_not_verified),
                              },
                            ],
                          }),
                        ),
                      fields.submit(own.tryIt, isWorth ? "side" : "main"),
                    );
                    return h.div.class("stack stack-l").children(
                      sheet,
                      tried !== null &&
                        h.div.class("stack stack-l").children(
                          h.section.class("card stack").children(
                            h.div.class("row-apart").children(
                              h.div
                                .class("row")
                                .children(
                                  h.h2(own.trial),
                                  isCurrent ? ImportStateMark(h, texts, tried.report) : Status(h, "quiet", own.changed),
                                ),
                              isWorth &&
                                RunButton(h, {
                                  props: {
                                    subject: {
                                      ...chosen,
                                      plan: tried.plan,
                                      isPartial: isRefusing(tried.report),
                                    },
                                    label: isRefusing(tried.report) ? own.runRest : own.run,
                                    look: "main",
                                    doubt: {
                                      question: own.question(format.count(addedIn(tried.report))),
                                      consequence: isRefusing(tried.report) ? own.rest : own.undone,
                                    },
                                  },
                                  onEmit: { Done: ({ result }) => Message.Run({ report: result }) },
                                }),
                            ),
                            Array.isReadonlyArrayEmpty(tried.report.faults) &&
                              ImportCounts(h, words, texts, tried.report),
                          ),
                          ...ImportFindings(h, words, texts, tried.report, nameOf),
                          isCurrent &&
                            Array.isReadonlyArrayEmpty(tried.report.faults) &&
                            ImportComparing(h, { props: { files, kinds: known, plan: tried.plan } }),
                        ),
                    );
                  },
                }),
              ),
          ),
      });
    },
  })
  .pipe(Component.provide([ListNames.layer, ListImporters.layer, TryImport.layer, RunImport.layer, ReadPlan.layer]));
