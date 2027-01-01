/** What a rule or a plan asks of the tickets that it is about: the fields to say it, and how it is told. */
import { Array, Duration, Function, Layer, Match, Option, pipe, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { languageOptions } from "#components/Profile";
import { Part } from "#components/Record";
import type { Wording } from "#components/Words";
import { inOrder } from "#domain/Language";
import { PlanCondition, TicketCondition } from "#domain/TicketConditions";
import { Priority, TicketMeaning } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import type { Reader } from "../../Links.ts";
import { ListProducts } from "../catalog/Parts.ts";
import { ListGroups } from "../customers/Groups.ts";
import { type Choices, choices, choicesLayer, colleaguesIn, departmentsIn, statusesIn } from "./Desk.ts";

/** What conditions can name, besides what a ticket can get. */
export interface Offers extends Choices {
  readonly groups: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly products: ReadonlyArray<{ readonly id: string; readonly name: Parameters<Wording["translate"]>[0] }>;
}

interface Read {
  readonly reads: { readonly visit: Reader };
}

/** All that conditions and actions can name. Whoever may not see products or groups is not asked for them. */
export const offerings = {
  ...choices,
  products: {
    query: ListProducts,
    args: ({ reads: { visit } }: Read) => (visit.sees("Products") ? {} : undefined),
  },
  groups: {
    query: ListGroups,
    args: ({ reads: { visit } }: Read) => (visit.sees("CustomerGroups") ? {} : undefined),
  },
} as const;
export const offeringsLayer = Layer.mergeAll(choicesLayer, ListProducts.layer, ListGroups.layer);

/** What of it is there for whoever looks. Nothing is waited for that they are not told. */
export const offeredTo = <E>(
  visit: Reader,
  // The queries of a page are there by their names alone, and nobody gets all of them at once.
  {
    canned,
    colleagues,
    departments,
    groups,
    placeholders,
    products,
    statuses,
  }: { readonly [K in keyof Offers]: AsyncResult.AsyncResult<Offers[K], E> },
): AsyncResult.AsyncResult<Offers, E> =>
  AsyncResult.all({
    canned,
    colleagues,
    departments,
    placeholders,
    statuses,
    groups: visit.sees("CustomerGroups") ? groups : AsyncResult.success([]),
    products: visit.sees("Products") ? products : AsyncResult.success([]),
  });

export interface Told {
  readonly texts: StaffTexts;
  readonly words: Wording;
}

/** In what a time is said. */
const Unit = Schema.Literals(["minutes", "hours", "days", "workMinutes", "workHours"]);
type Unit = typeof Unit.Type;
/** How many minutes one of it has. */
const units: Readonly<Record<Unit, number>> = { minutes: 1, hours: 60, days: 1440, workMinutes: 1, workHours: 60 };
const inWorkTime = Schema.is(Schema.Literals(["workMinutes", "workHours"]));

/** At most a year, in each unit. */
const limits = Array.map(Unit.literals, (unit) => {
  const most = 525_600 / units[unit];
  return Schema.makeFilter(
    (time: { readonly amount: number; readonly unit: Unit }) =>
      time.unit !== unit || time.amount <= most || { path: ["amount"], issue: `at most ${most}` },
    { problem: { _tag: "OutOfRange", least: 1, most } },
  );
});

/** A condition about some time, as one says it: a number of hours or days. */
const lasting = <Tag extends "Age" | "Silence">(tag: Tag) =>
  Schema.Struct({
    _tag: Schema.Literal(tag),
    isNot: Schema.Boolean,
    amount: Schema.Int.check(Schema.isGreaterThan(0)),
    unit: Unit,
  }).check(...limits);

/** A condition as it stands in a form. */
export const ConditionRow = Schema.Union([
  ...Record.values(Struct.omit(TicketCondition.cases, ["Silence", "Age"])),
  lasting("Silence"),
  lasting("Age"),
]);
export type ConditionRow = typeof ConditionRow.Type;
type Row = typeof ConditionRow.Encoded;
type Kind = Row["_tag"];

type Encoded = typeof TicketCondition.Encoded;

/** What something planned can ask as well. */
export const PlanRow = Schema.Union([ConditionRow, PlanCondition.cases.Replied, PlanCondition.cases.Changed]);
export type PlanRow = typeof PlanRow.Type;
type Planned = typeof PlanRow.Encoded;

export const conditionOf = (row: ConditionRow): TicketCondition => {
  if (row._tag !== "Silence" && row._tag !== "Age") return row;
  const { _tag, amount, isNot, unit } = row;
  return { _tag, isNot, minutes: amount * units[unit], inWorkTime: inWorkTime(unit) };
};

/** The largest unit of which it is a whole number. */
const unitOf = (minutes: number, isWork: boolean): Unit => {
  const isWhole = (unit: Unit) => minutes % units[unit] === 0;
  if (isWork) return isWhole("workHours") ? "workHours" : "workMinutes";
  return isWhole("days") ? "days" : isWhole("hours") ? "hours" : "minutes";
};

export const rowOf = (condition: Encoded): Row => {
  if (condition._tag !== "Silence" && condition._tag !== "Age") return condition;
  const { _tag, inWorkTime: isWork, isNot, minutes } = condition;
  const unit = unitOf(minutes, isWork);
  return { _tag, isNot, amount: minutes / units[unit], unit };
};

type Since = typeof PlanCondition.cases.Changed.Type | typeof PlanCondition.cases.Replied.Type;
const isSince = (row: { readonly _tag: string }): row is Since => row._tag === "Replied" || row._tag === "Changed";

export const planConditionOf = (row: PlanRow): PlanCondition => (isSince(row) ? row : conditionOf(row));
export const planRowOf = (condition: typeof PlanCondition.Encoded): Planned =>
  isSince(condition) ? condition : rowOf(condition);

const isNot = false;

/** What a condition says at first. */
const begun: { readonly [K in Kind]: Extract<Row, { readonly _tag: K }> } = {
  Department: { _tag: "Department", isNot, departments: [] },
  Status: { _tag: "Status", isNot, ticketStatuses: [] },
  Meaning: { _tag: "Meaning", isNot, meanings: [] },
  Priority: { _tag: "Priority", isNot, priorities: [] },
  Assignee: { _tag: "Assignee", isNot, admins: [] },
  Unassigned: { _tag: "Unassigned", isNot },
  Watcher: { _tag: "Watcher", isNot, admins: [] },
  Group: { _tag: "Group", isNot, groups: [] },
  Product: { _tag: "Product", isNot, products: [] },
  Tag: { _tag: "Tag", isNot, tags: [] },
  Language: { _tag: "Language", isNot, languages: [] },
  Source: { _tag: "Source", isNot, sources: [] },
  Words: { _tag: "Words", isNot, words: [] },
  Answered: { _tag: "Answered", isNot },
  Late: { _tag: "Late", isNot },
  Open: { _tag: "Open", isNot, atLeast: 2 },
  Silence: { _tag: "Silence", isNot, amount: 4, unit: "hours" },
  Age: { _tag: "Age", isNot, amount: 1, unit: "days" },
};
export const firstCondition: Row = begun.Department;

interface Named {
  readonly value: string;
  readonly label: string;
}

type Lasting = Extract<Row, { readonly _tag: "Age" | "Silence" }>;

/** With what a condition compares: some of what there is, words, a number, or some time. */
type Compared<R> =
  | {
      readonly _tag: "Some";
      readonly name: string;
      readonly value: ReadonlyArray<string>;
      readonly options: ReadonlyArray<Named>;
      readonly put: (value: ReadonlyArray<string>) => R;
    }
  | {
      readonly _tag: "Texts";
      readonly name: string;
      readonly value: ReadonlyArray<string>;
      /** Whether each of them is a single word. */
      readonly isShort: boolean;
      readonly put: (value: ReadonlyArray<string>) => R;
    }
  | { readonly _tag: "Number"; readonly value: number; readonly put: (value: number) => R }
  | { readonly _tag: "Time"; readonly row: Lasting; readonly put: (row: Lasting) => R }
  | { readonly _tag: "Nothing" };

const named = <A extends string>(values: ReadonlyArray<A>, names: Readonly<Record<A, string>>): ReadonlyArray<Named> =>
  Array.map(values, (value) => ({ value, label: names[value] }));

const comparedIn = (
  { texts, words }: Told,
  { colleagues, departments, groups, products, statuses }: Offers,
  row: Row,
): Compared<Row> => {
  const { ticketMeaning, priority } = words.messages.vocabulary;
  const { tickets } = texts.support;
  const people = colleaguesIn(colleagues, null, tickets.me);
  const nothing = { _tag: "Nothing" } as const;
  return Match.valueTags(row, {
    Department: (one): Compared<Row> => ({
      _tag: "Some",
      name: "departments",
      value: one.departments,
      options: departmentsIn(words, departments),
      put: (value) => ({ ...one, departments: value }),
    }),
    Status: (one): Compared<Row> => ({
      _tag: "Some",
      name: "ticketStatuses",
      value: one.ticketStatuses,
      options: statusesIn(words, statuses),
      put: (value) => ({ ...one, ticketStatuses: value }),
    }),
    Meaning: (one): Compared<Row> => ({
      _tag: "Some",
      name: "meanings",
      value: one.meanings,
      options: named(TicketMeaning.literals, ticketMeaning),
      put: (value) => ({ ...one, meanings: Array.filter(TicketMeaning.literals, (each) => value.includes(each)) }),
    }),
    Priority: (one): Compared<Row> => ({
      _tag: "Some",
      name: "priorities",
      value: one.priorities,
      options: named(Priority.literals, priority),
      put: (value) => ({ ...one, priorities: Array.filter(Priority.literals, (each) => value.includes(each)) }),
    }),
    Assignee: (one): Compared<Row> => ({
      _tag: "Some",
      name: "admins",
      value: one.admins,
      options: people,
      put: (value) => ({ ...one, admins: value }),
    }),
    Watcher: (one): Compared<Row> => ({
      _tag: "Some",
      name: "admins",
      value: one.admins,
      options: people,
      put: (value) => ({ ...one, admins: value }),
    }),
    Group: (one): Compared<Row> => ({
      _tag: "Some",
      name: "groups",
      value: one.groups,
      options: Array.map(groups, ({ id, name }) => ({ value: id, label: name })),
      put: (value) => ({ ...one, groups: value }),
    }),
    Product: (one): Compared<Row> => ({
      _tag: "Some",
      name: "products",
      value: one.products,
      options: Array.map(products, ({ id, name }) => ({ value: id, label: words.translate(name) })),
      put: (value) => ({ ...one, products: value }),
    }),
    Language: (one): Compared<Row> => ({
      _tag: "Some",
      name: "languages",
      value: one.languages,
      options: languageOptions(words.languages, one.languages),
      put: (value) => ({
        ...one,
        languages: Array.filter(inOrder([...words.languages, ...one.languages]), (each) => value.includes(each)),
      }),
    }),
    Source: (one): Compared<Row> => ({
      _tag: "Some",
      name: "sources",
      value: one.sources,
      options: named(Struct.keys(texts.support.ticket.sources), texts.support.ticket.sources),
      put: (value) => ({
        ...one,
        sources: Array.filter(Struct.keys(texts.support.ticket.sources), (each) => value.includes(each)),
      }),
    }),
    Tag: (one): Compared<Row> => ({
      _tag: "Texts",
      name: "tags",
      value: one.tags,
      isShort: true,
      put: (value) => ({ ...one, tags: value }),
    }),
    Words: (one): Compared<Row> => ({
      _tag: "Texts",
      name: "words",
      value: one.words,
      isShort: false,
      put: (value) => ({ ...one, words: value }),
    }),
    Open: (one): Compared<Row> => ({
      _tag: "Number",
      value: one.atLeast,
      put: (atLeast) => ({ ...one, atLeast }),
    }),
    Silence: (one): Compared<Row> => ({ _tag: "Time", row: one, put: Function.identity }),
    Age: (one): Compared<Row> => ({ _tag: "Time", row: one, put: Function.identity }),
    Unassigned: () => nothing,
    Answered: () => nothing,
    Late: () => nothing,
  });
};

/** Any condition as a form holds it. */
interface Asked {
  readonly _tag: string;
  readonly isNot: boolean;
}

/** The conditions that somebody can choose among: what each says at first, how it is called, and with what it compares. */
export interface Kinds<R extends Asked> {
  readonly begun: Readonly<Record<R["_tag"], R>>;
  readonly names: (texts: StaffTexts) => Readonly<Record<R["_tag"], string>>;
  readonly compared: (told: Told, offers: Offers, row: R) => Compared<R>;
}

/** Those of a rule. */
export const ofRules: Kinds<Row> = {
  begun,
  names: ({ support }) => support.rules.condition,
  compared: comparedIn,
};

/** Those of something planned. */
export const ofPlans: Kinds<Planned> = {
  begun: { Replied: { _tag: "Replied", isNot }, Changed: { _tag: "Changed", isNot }, ...begun },
  names: ({ support }) => ({ ...support.plans.condition, ...support.rules.condition }),
  compared: (told, offers, row) => (isSince(row) ? { _tag: "Nothing" } : comparedIn(told, offers, row)),
};

/** What stands between a condition and that with which it compares. */
const operatorsOf = ({ texts, words }: Told, { _tag }: Compared<unknown>) => {
  const { common } = words.messages;
  const { reaches } = texts.support.rules;
  const { holds, is } = texts.views.operators;
  return { Some: is, Texts: holds, Number: reaches, Time: reaches, Nothing: { yes: common.yes, no: common.no } }[_tag];
};

/** One condition in a form: what it is about, how it is meant, and with what it compares. */
const ConditionFields = <M, Whole extends object, R extends Asked>(
  h: Html.H<M>,
  told: Told,
  form: Fields.Parts<Whole>,
  offers: Offers,
  kinds: Kinds<R>,
  cell: Form.Cell<R, Whole>,
) => {
  const fields = Fields.of(h, told.words, form);
  const own = told.texts.support.rules;
  const row = cell.value;
  const names = kinds.names(told.texts);
  const compared = kinds.compared(told, offers, row);
  const operators = operatorsOf(told, compared);
  const says = { label: own.value };
  const within = <A>(name: string, value: A, put: (value: A) => R) => ({
    path: `${cell.path}.${name}`,
    value,
    set: (next: A) => cell.set(put(next)),
  });
  // What nobody can name here is no choice, unless it was made before.
  const isOffered = (kind: R["_tag"]) =>
    kind === row._tag ||
    !(
      (kind === "Group" && Array.isReadonlyArrayEmpty(offers.groups)) ||
      (kind === "Product" && Array.isReadonlyArrayEmpty(offers.products))
    );
  const values = Match.valueTags(compared, {
    Some: ({ name, options, put, value }) => [fields.several(within(name, value, put), { ...says, options })],
    Texts: ({ isShort, name, put, value }) => [
      isShort ? fields.names(within(name, value, put), says) : fields.phrases(within(name, value, put), says),
    ],
    Number: ({ put, value }) => [fields.integer(within("atLeast", value, put), says)],
    Time: ({ put, row: time }) => [
      fields.integer(
        within("amount", time.amount, (amount) => put({ ...time, amount })),
        says,
      ),
      fields.select<Unit>(
        within("unit", time.unit, (unit) => put({ ...time, unit })),
        {
          label: own.unit,
          options: Array.map(Unit.literals, (value) => ({ value, label: own.units[value] })),
        },
      ),
    ],
    Nothing: () => [],
  });
  // What compares with nothing has the room for itself.
  const compares = Array.isReadonlyArrayNonEmpty(values);
  return h.div.class("condition", compares && "condition-triple").children(
    fields.select<R["_tag"]>(
      { path: `${cell.path}._tag`, value: row._tag, set: (kind) => cell.set(kinds.begun[kind]) },
      {
        label: own.field,
        options: Array.map(Array.filter(Struct.keys(kinds.begun), isOffered), (value) => ({
          value,
          label: names[value],
        })),
      },
    ),
    fields.select<"no" | "yes">(
      {
        path: `${cell.path}.isNot`,
        value: row.isNot ? "no" : "yes",
        set: (chosen) => cell.set({ ...row, isNot: chosen === "no" }),
      },
      {
        label: told.texts.views.operator,
        options: [
          { value: "yes", label: operators.yes },
          { value: "no", label: operators.no },
        ],
      },
    ),
    compares && h.div.class("condition-value").children(...values),
  );
};

/** The conditions of a form with how they belong together, one in each row, and a button that adds another. */
export const ConditionPart = <M, Whole extends object, R extends Asked>(
  h: Html.H<M>,
  told: Told,
  form: Fields.Parts<Whole>,
  offers: Offers,
  kinds: Kinds<R>,
  { path, set, value }: Form.Cell<{ readonly needs: "all" | "any"; readonly of: ReadonlyArray<R> }, Whole>,
  /** What another one says at first. */
  next: R,
) => {
  const fields = Fields.of(h, told.words, form);
  const own = told.texts.support.rules;
  const rows: Form.Cell<ReadonlyArray<R>, Whole> = {
    path: `${path}.of`,
    value: value.of,
    set: (of) => set({ ...value, of }),
  };
  return h.section.class("rule-part").children(
    Part(
      h,
      {
        title: own.when,
        more: h.div.class("unlabelled").children(
          fields.select<"all" | "any">(
            { path: `${path}.needs`, value: value.needs, set: (needs) => set({ ...value, needs }) },
            {
              label: own.needs,
              options: [
                { value: "all", label: own.needing.all },
                { value: "any", label: own.needing.any },
              ],
            },
          ),
        ),
      },
      h.div
        .class("unlabelled")
        .children(
          fields.added(
            rows,
            { label: own.when, entry: (cell) => ConditionFields(h, told, form, offers, kinds, cell) },
            h.div(fields.changes(own.addCondition, Form.added(rows, next), "add")),
          ),
        ),
    ),
  );
};

/** With what a condition compares, as people read it. */
const comparedText = ({ texts, words }: Told, compared: Compared<unknown>): string =>
  Match.valueTags(compared, {
    Some: ({ options, value }) =>
      pipe(
        Array.filter(options, (option) => Array.contains(value, option.value)),
        Array.map(({ label }) => label),
        // Whoever may not see what it names sees that it names something.
        (names) => (Array.isReadonlyArrayEmpty(names) ? "–" : words.format.list(names)),
      ),
    Texts: ({ value }) => words.format.list(value),
    Number: ({ value }) => words.format.number(value),
    Time: ({ row: { amount, unit } }) => {
      const time = words.format.duration(Duration.minutes(amount * units[unit]));
      return inWorkTime(unit) ? texts.support.rules.working(time) : time;
    },
    Nothing: () => "",
  });

/** Some conditions, each in a line. */
export const ConditionLines = <M, R extends Asked>(
  h: Html.H<M>,
  told: Told,
  { needs, of }: { readonly needs: "all" | "any"; readonly of: ReadonlyArray<R> },
  kinds: Kinds<R>,
  offers: Offers,
) => {
  const own = told.texts.support.rules;
  const names: Readonly<Record<string, string>> = kinds.names(told.texts);
  return h.ul.class("rule-lines").children(
    needs === "any" && of.length > 1 && h.li.key("needs").class("faint").children(own.needing.any),
    ...Array.map(of, (row, index) => {
      const compared = kinds.compared(told, offers, row);
      const operators = operatorsOf(told, compared);
      return h.li
        .key(`${index}`)
        .children(
          h.span.class("faint").children(names[row._tag]),
          " ",
          h.span.class(compared._tag !== "Nothing" && "faint").children(row.isNot ? operators.no : operators.yes),
          " ",
          comparedText(told, compared),
        );
    }),
  );
};

/** The only department that some conditions leave, as they stand in a form. */
export const departmentIn = ({
  needs,
  of,
}: {
  readonly needs: "all" | "any";
  readonly of: ReadonlyArray<Row>;
}): string | null =>
  needs === "any"
    ? null
    : Option.getOrNull(
        Array.findFirst(of, (row) =>
          row._tag === "Department" && !row.isNot && row.departments.length === 1
            ? Array.head(row.departments)
            : Option.none(),
        ),
      );
