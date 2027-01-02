/**
 * The pages, the sections and the commands that plugins bring, as the loader checks them: that each has its English
 * words, asks for what wsctl can draw, needs something that wsctl knows, and speaks through a connector of its plugin.
 * What a plugin then shows is checked each time, as nobody else does.
 */
import { Array, type Context, Effect, Match, Option, Predicate, Record, Result, Schema, Struct } from "effect";

import type { Refused } from "#domain/Errors";
import { type Field, fieldsOf, ModuleName, type SettingsSchema } from "#domain/Modules";
import { Permission } from "#domain/Permission";
import {
  mostPluginRows,
  NoticeLook,
  PageCellKind,
  type PluginContent,
  type PluginDeed,
  type PluginPage,
  PluginPart,
} from "#domain/PluginPages";
import { Cell, type CellKind } from "#domain/Reports";
import { ContactPermission } from "#domain/Vocabulary";
import type * as Kinds from "#plugin/Kinds";
import type { Part } from "#plugin/Part";
import type { Plugin } from "#plugin/Plugin";

import type { Failure } from "../database/Database.ts";
import type { Lent } from "../modules/Connector.ts";
import type { ModuleError } from "../modules/ModuleError.ts";
import { inEvery, labelled, type Say, SettingWords, Text, wrongSettings } from "./Saying.ts";

const settings = Schema.optionalKey(Schema.Record(Schema.String, SettingWords));

export const PageWords = Schema.Struct({
  label: Text,
  about: Text,
  parts: Schema.optionalKey(
    Schema.Record(
      Schema.String,
      Schema.Struct({
        label: Schema.optionalKey(Text),
        columns: Schema.optionalKey(Schema.Record(Schema.String, Text)),
      }),
    ),
  ),
  deeds: Schema.optionalKey(
    Schema.Record(
      Schema.String,
      Schema.Struct({ label: Text, hint: Schema.optionalKey(Text), answer: Schema.optionalKey(Text), settings }),
    ),
  ),
});
type PageWords = typeof PageWords.Type;

export const CommandWords = Schema.Struct({ about: Text, settings });

/** What a plugin may use on its pages. As wsctl has them, only the connector is missing, which is another one each time. */
export type Uses = Kinds.Services | Lent;

/** Something that can be done on such a page, with what wsctl has to know before. */
export interface BroughtDeed<Needs, R = Lent> {
  readonly view: PluginDeed;
  readonly needs: Needs;
  /** The table whose rows it is for. Null if it is for the whole. */
  readonly of: string | null;
  readonly settings: SettingsSchema;
  readonly does: Kinds.DeedKind<Needs, Kinds.Viewed, R>["does"];
}

export interface BroughtPage<Needs, R = Lent> {
  readonly plugin: ModuleName;
  readonly view: PluginPage;
  readonly needs: Needs;
  /** The connector through which it speaks to another system. */
  readonly by: ModuleName | null;
  readonly deeds: ReadonlyArray<BroughtDeed<Needs, R>>;
  /** What it shows now, with everything that the plugin lets be done. Null if it shows nothing. */
  readonly read: (viewed: Kinds.Viewed) => Effect.Effect<Omit<PluginContent, "deeds"> | null, ModuleError | Failure, R>;
}

export interface BroughtPages<R = Lent> {
  readonly staff: ReadonlyArray<BroughtPage<Permission, R>>;
  readonly customer: ReadonlyArray<BroughtPage<ContactPermission, R>>;
}

/** A command that a plugin adds to the program. */
export interface BroughtCommand<R = Lent> {
  readonly plugin: ModuleName;
  readonly name: ModuleName;
  readonly about: string;
  readonly by: ModuleName | null;
  /** What it is told. */
  readonly fields: ReadonlyArray<Field>;
  readonly settings: SettingsSchema;
  readonly does: (
    ...told: Parameters<Kinds.CommandKind["does"]>
  ) => Effect.Effect<ReadonlyArray<string>, ModuleError | Refused | Failure, R>;
}

/** All that a plugin brings of this, with the services that wsctl gives every module. */
export const supplied = (
  { commands, customer, staff }: BroughtPages<Uses> & { readonly commands: ReadonlyArray<BroughtCommand<Uses>> },
  shared: Context.Context<Kinds.Services>,
): BroughtPages & { readonly commands: ReadonlyArray<BroughtCommand> } => {
  const pageOf = <Needs>({ deeds, read, ...page }: BroughtPage<Needs, Uses>): BroughtPage<Needs> => ({
    ...page,
    read: (viewed) => Effect.provideContext(read(viewed), shared),
    deeds: Array.map(deeds, ({ does, ...deed }) => ({
      ...deed,
      does: (viewed, row, filled) => Effect.provideContext(does(viewed, row, filled), shared),
    })),
  });
  return {
    staff: Array.map(staff, pageOf),
    customer: Array.map(customer, pageOf),
    commands: Array.map(commands, ({ does, ...command }) => ({
      ...command,
      does: (filled) => Effect.provideContext(does(filled), shared),
    })),
  };
};

const decodeCells = Schema.decodeUnknownEffect(Schema.toType(Schema.Array(Cell)));

/** A row that a plugin gives, as cells in the order of its columns. A value of another kind is a mistake of the plugin. */
export const cellsOf = (columns: ReadonlyArray<readonly [string, CellKind]>, row: Readonly<Record<string, unknown>>) =>
  Effect.orDie(
    decodeCells(
      Array.map(columns, ([column, _tag]) => {
        const value = row[column];
        return Predicate.isNullish(value) ? { _tag: "Nothing" } : { _tag, value };
      }),
    ),
  );

const Named = Schema.Record(Schema.String, Schema.Unknown);
const Said = Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)]);
const decodeFacts = Schema.decodeUnknownEffect(Schema.toType(Named));
const decodeRows = Schema.decodeUnknownEffect(
  Schema.toType(
    Schema.Array(
      Schema.StructWithRest(
        Schema.Struct({ id: Schema.NonEmptyString, deeds: Schema.optionalKey(Schema.Array(Schema.String)) }),
        [Named],
      ),
    ),
  ),
);
const decodeNotice = Schema.decodeUnknownEffect(Schema.Struct({ look: NoticeLook, text: Said }));
const decodeSaid = Schema.decodeUnknownEffect(Said);
const decodeParts = Schema.decodeUnknownEffect(Schema.toType(Schema.Array(PluginPart)));
const decodeNames = Schema.decodeUnknownEffect(Schema.UndefinedOr(Schema.Array(Schema.String)));

/** What names a row and what can be done with it, which no column is called. */
const ownNames = ["id", "deeds"] as const;

/** Of what can be done, what a plugin lets be done now: all, unless it says so. */
const letBe = (
  deeds: ReadonlyArray<{ readonly name: ModuleName; readonly of: string | null }>,
  of: string | null,
  named: ReadonlyArray<string> | undefined,
): ReadonlyArray<ModuleName> =>
  Array.map(
    Array.filter(deeds, (deed) => deed.of === of && (named === undefined || Array.contains(named, deed.name))),
    Struct.get("name"),
  );

type Labels = NonNullable<PageWords["parts"]>;

/** Makes what a plugin gives for its parts into what a page shows, with their words. */
const shownBy = (
  parts: Readonly<Record<string, Part>>,
  labels: Labels,
  deeds: ReadonlyArray<{ readonly name: ModuleName; readonly of: string | null }>,
  say: Say,
) => {
  const titles = Record.map(parts, (_, name) => {
    const title = labels[name]?.label;
    return title === undefined ? null : say(title, "parts", name, "label");
  });
  const columnsOf = (name: string, columns: Readonly<Record<string, PageCellKind>>) =>
    Array.map(Record.toEntries(columns), ([column, kind]) => ({
      name: column,
      kind,
      label: say(labels[name]?.columns?.[column] ?? column, "parts", name, "columns", column),
    }));
  return Effect.fnUntraced(function* (given: Readonly<Record<string, unknown>>, language: string) {
    const inWords = (text: typeof Said.Type) => (Predicate.isString(text) ? { [language]: text } : text);
    const shown = yield* Effect.forEach(Record.toEntries(parts), ([name, part]) => {
      const said = given[name];
      const title = titles[name] ?? null;
      const noted = (details: object) => [{ _tag: part._tag, name, ...details }];
      if (Predicate.isNullish(said)) return Effect.succeed([]);
      return Match.valueTags(part, {
        Facts: ({ columns }) =>
          Effect.gen(function* () {
            const cells = yield* cellsOf(Record.toEntries(columns), yield* decodeFacts(said));
            const facts = Array.zipWith(columnsOf(name, columns), cells, ({ label }, value) => ({ label, value }));
            return noted({ title, facts: Array.filter(facts, ({ value }) => value._tag !== "Nothing") });
          }),
        Table: ({ columns }) =>
          Effect.gen(function* () {
            const all = yield* decodeRows(said);
            const rows = yield* Effect.forEach(Array.take(all, mostPluginRows), (row) =>
              Effect.map(cellsOf(Record.toEntries(columns), row), (cells) => ({
                id: row.id,
                cells,
                deeds: letBe(deeds, name, row.deeds),
              })),
            );
            return noted({
              title,
              columns: columnsOf(name, columns),
              isComplete: all.length <= mostPluginRows,
              rows,
            });
          }),
        Notice: () => Effect.map(decodeNotice(said), ({ look, text }) => noted({ look, text: inWords(text) })),
        Text: () => Effect.map(decodeSaid(said), (text) => noted({ title, text: inWords(text) })),
      });
    });
    return {
      parts: yield* decodeParts(Array.flatten(shown)),
      offered: letBe(deeds, null, yield* decodeNames(given["deeds"])),
    };
  }, Effect.orDie);
};

const isName: Predicate.Predicate<string> = Schema.is(ModuleName);
const isKind = Schema.is(PageCellKind);
const isPermission = Schema.is(Permission);
const isRight = Schema.is(ContactPermission);

/** The connector that something of a plugin speaks through, by the name that the plugin gives it, or that there is none such. */
const connectorOf = (
  by: Kinds.ConnectorKind | null,
  { provides: { connectors = {} } }: Plugin,
): { readonly by: ModuleName | null; readonly problems: ReadonlyArray<string> } => {
  if (by === null) return { by, problems: [] };
  const found = Array.findFirst(Record.toEntries(connectors), ([, connector]) => connector === by);
  return Option.match(found, {
    onNone: () => ({ by: null, problems: ["It speaks through a connector that the plugin does not bring."] }),
    onSome: ([name]) => ({ by: ModuleName.make(name), problems: [] }),
  });
};

/** What is wrong with the parts of a page and their words. */
const wrongParts = (parts: Readonly<Record<string, Part>>, labels: Labels): ReadonlyArray<string> =>
  Array.isReadonlyArrayEmpty(Struct.keys(parts))
    ? ["It has no parts."]
    : Array.flatMap(Record.toEntries(parts), ([name, part]) => {
        if (name === "deeds") return ["No part can have the name deeds."];
        if (part._tag === "Notice" || part._tag === "Text") return [];
        return Array.flatMap(Record.toEntries(part.columns), ([column, kind]) => [
          ...(isKind(kind)
            ? []
            : [`${column} of ${name} holds ${globalThis.String(kind)}, which is no kind of value.`]),
          ...(labels[name]?.columns?.[column] === undefined
            ? [`The English word of ${column} of ${name} is missing.`]
            : []),
          ...(part._tag === "Table" && Array.contains<string>(ownNames, column)
            ? [`No column of ${name} can have the name ${column}.`]
            : []),
        ]);
      });

/** Describes what can be done on a page, or says what is wrong with it. */
const deedsOf = <Needs>(
  { deeds, parts }: Pick<Kinds.PageKind, "parts"> & { readonly deeds: Readonly<Record<string, Kinds.DeedKind<Needs>>> },
  words: NonNullable<PageWords["deeds"]>,
  isKnown: (needs: unknown) => boolean,
  sayOf: Say,
): { readonly deeds: ReadonlyArray<BroughtDeed<Needs, Uses>>; readonly problems: ReadonlyArray<string> } => {
  const all = Array.map(Record.toEntries(deeds), ([name, { answers, asks, does, isGrave, needs, of }]) => {
    const own = words[name];
    const say: Say = (text, ...path) => sayOf(text, "deeds", name, ...path);
    const { fields, missing } = labelled(fieldsOf(asks), { words: own?.settings ?? {}, say, of: name });
    const problems = [
      ...(isName(name) ? [] : [`The deed "${name}" has a name that cannot be used.`]),
      ...(isKnown(needs) ? [] : [`${name} needs ${globalThis.String(needs)}, which nobody can be allowed.`]),
      ...(of === null || parts[of]?._tag === "Table"
        ? []
        : [`${name} is for the rows of ${globalThis.String(of)}, which is no table.`]),
      ...wrongSettings(asks, name),
      ...(own === undefined ? [`The English words of ${name} are missing.`] : missing),
      ...(own !== undefined && answers === "secret" && own.answer === undefined
        ? [`The English word for the answer of ${name} is missing.`]
        : []),
    ];
    return {
      problems,
      deed: {
        of,
        needs,
        does,
        settings: asks,
        view: {
          name: ModuleName.make(isName(name) ? name : "unnamed"),
          label: say(own?.label ?? name, "label"),
          hint: own?.hint === undefined ? null : say(own.hint, "hint"),
          isGrave,
          fields,
          answers:
            answers === null
              ? null
              : answers === "link"
                ? { _tag: "Link" as const }
                : { _tag: "Secret" as const, label: say(own?.answer ?? name, "answer") },
        },
      },
    };
  });
  return { deeds: Array.map(all, Struct.get("deed")), problems: Array.flatMap(all, Struct.get("problems")) };
};

type Any = Kinds.PageKind | Kinds.SectionKind;

const describePage = (plugin: Plugin, shelf: "pages" | "sections", name: string, kind: Any, words: PageWords) => {
  const say: Say = (text, ...path) => inEvery(plugin.texts, text, [shelf, name, ...path]);
  const { by, problems: astray } = connectorOf(kind.by, plugin);
  const labels = words.parts ?? {};
  const view: PluginPage = {
    name: `${plugin.name}:${name}`,
    on: "on" in kind ? kind.on : null,
    area: "area" in kind ? kind.area : null,
    title: say(words.label, "label"),
    about: say(words.about, "about"),
  };
  const made = <Needs>(
    sheet: { readonly needs: Needs; readonly deeds: Readonly<Record<string, Kinds.DeedKind<Needs>>> },
    isKnown: (needs: unknown) => boolean,
  ) => {
    const { deeds, problems } = deedsOf({ parts: kind.parts, deeds: sheet.deeds }, words.deeds ?? {}, isKnown, say);
    const show = shownBy(
      kind.parts,
      labels,
      Array.map(deeds, ({ of, view: { name: deed } }) => ({ of, name: deed })),
      say,
    );
    return {
      problems: [
        ...(isName(name) ? [] : ["It has a name that cannot be used."]),
        ...(isKnown(sheet.needs) ? [] : [`It needs ${globalThis.String(sheet.needs)}, which nobody can be allowed.`]),
        ...astray,
        ...wrongParts(kind.parts, labels),
        ...problems,
      ],
      page: {
        plugin: ModuleName.make(plugin.name),
        view,
        by,
        needs: sheet.needs,
        deeds,
        // What a plugin throws before it gives an effect is a defect as any other.
        read: (viewed: Kinds.Viewed) =>
          Effect.flatMap(
            Effect.suspend(() => kind.read(viewed)),
            (given) => (given === null ? Effect.succeed(null) : show(given, viewed.language)),
          ),
      },
    };
  };
  return kind.side === "staff"
    ? { side: kind.side, ...made(kind, isPermission) }
    : { side: kind.side, ...made(kind, isRight) };
};

const noPages: BroughtPages<Uses> = { staff: [], customer: [] };

/** Describes the pages and sections of a plugin with their words, or says what is wrong with them. */
export const describePages = (
  plugin: Plugin,
  english: {
    readonly pages?: Readonly<Record<string, PageWords>>;
    readonly sections?: Readonly<Record<string, PageWords>>;
  },
): Result.Result<BroughtPages<Uses>, ReadonlyArray<string>> => {
  const { pages = {}, sections = {} } = plugin.provides;
  const all = Array.flatMap(
    [
      { shelf: "pages", called: "page", kinds: pages },
      { shelf: "sections", called: "section", kinds: sections },
    ] as const,
    ({ called, kinds, shelf }) =>
      Array.map(Record.toEntries<string, Any>(kinds), ([name, kind]) => {
        const words = english[shelf]?.[name];
        if (words === undefined) return Result.fail([`The English words of the ${called} ${name} are missing.`]);
        const { problems, ...found } = describePage(plugin, shelf, name, kind, words);
        return Array.isReadonlyArrayNonEmpty(problems)
          ? Result.fail(Array.map(problems, (problem) => `The ${called} ${name}: ${problem}`))
          : Result.succeed(found);
      }),
  );
  const problems = [
    ...Array.flatten(Array.getFailures(all)),
    ...Array.map(
      Array.intersection(Struct.keys(pages), Struct.keys(sections)),
      (name) => `The name ${name} is that of a page and of a section.`,
    ),
  ];
  return Array.isReadonlyArrayNonEmpty(problems)
    ? Result.fail(problems)
    : Result.succeed(
        Array.reduce(Array.getSuccesses(all), noPages, (found, one): BroughtPages<Uses> =>
          one.side === "staff"
            ? { ...found, staff: [...found.staff, one.page] }
            : { ...found, customer: [...found.customer, one.page] },
        ),
      );
};

/** The same of its commands. */
export const describeCommands = (
  plugin: Plugin,
  english: Readonly<Record<string, typeof CommandWords.Type>> = {},
): Result.Result<ReadonlyArray<BroughtCommand<Uses>>, ReadonlyArray<string>> => {
  const all = Array.map(Record.toEntries(plugin.provides.commands ?? {}), ([name, { asks, by: through, does }]) => {
    const words = english[name];
    if (words === undefined) return Result.fail([`The English words of the command ${name} are missing.`]);
    const { by, problems: astray } = connectorOf(through, plugin);
    const say: Say = (text, ...path) => inEvery(plugin.texts, text, ["commands", name, ...path]);
    const { fields, missing } = labelled(fieldsOf(asks), { words: words.settings ?? {}, say, of: name });
    const problems = [
      ...(isName(name) ? [] : ["It has a name that cannot be used."]),
      ...astray,
      ...wrongSettings(asks, name),
      ...missing,
      ...Array.flatMap(fields, ({ input, name: field }) =>
        input._tag === "Secret"
          ? [`It is told ${field}, which is secret, and a command line is none.`]
          : input._tag === "Translated"
            ? [`It is told ${field} in several languages, which a command line cannot hold.`]
            : [],
      ),
    ];
    return Array.isReadonlyArrayNonEmpty(problems)
      ? Result.fail(Array.map(problems, (problem) => `The command ${name}: ${problem}`))
      : Result.succeed<BroughtCommand<Uses>>({
          plugin: ModuleName.make(plugin.name),
          name: ModuleName.make(name),
          about: words.about,
          by,
          fields,
          settings: asks,
          does,
        });
  });
  const problems = Array.flatten(Array.getFailures(all));
  return Array.isReadonlyArrayNonEmpty(problems) ? Result.fail(problems) : Result.succeed(Array.getSuccesses(all));
};
