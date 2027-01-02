/** The views of a list: those that it has by itself, those that staff have kept, and the form that keeps another one. */
import { Array, Equal, Option, pipe, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import * as Fields from "#components/Fields";
import { currencyOf, Part } from "#components/Filter";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { currencyChoices } from "#components/Profile";
import { Rights } from "#components/Rights";
import { Facts } from "#components/Show";
import { Views } from "#components/Views";
import { Words, type Wording } from "#components/Words";
import { written } from "#domain/AllBut";
import { SavedViewId } from "#domain/Ids";
import { noNumber } from "#domain/Problem";
import { ReaderKind } from "#domain/Reader";
import { mostInView, type SavedViewEntry, SavedViewInput, ViewConditions, ViewedList } from "#domain/SavedViews";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, queries } from "./Client.ts";
import { going } from "./Going.ts";
import { readerCells } from "./Readers.ts";
import { ListRoleNames } from "./Roles.ts";
import { Texts } from "./Texts.ts";
import { addressOf } from "./Viewed.ts";
import { Visit } from "./Visit.ts";

const group = "planning";

class ListViews extends UiHttpApi.QueryService<ListViews>()("staff/ListViews", {
  ...queries,
  group,
  endpoint: "views",
}) {}
export class CountMatches extends UiHttpApi.QueryService<CountMatches>()("staff/CountMatches", {
  ...queries,
  group,
  endpoint: "matches",
}) {}
class AddView extends UiHttpApi.CommandService<AddView>()("staff/AddView", {
  ...commands,
  group,
  endpoint: "addView",
}) {}
class EditView extends UiHttpApi.CommandService<EditView>()("staff/EditView", {
  ...commands,
  group,
  endpoint: "editView",
}) {}
class RemoveView extends UiHttpApi.CommandService<RemoveView>()("staff/RemoveView", {
  ...commands,
  group,
  endpoint: "removeView",
}) {}

const AddForm = Form.make("AddForm", { input: SavedViewInput, command: AddView, args: (payload) => ({ payload }) });
const EditForm = Form.about("EditForm", SavedViewId, {
  input: SavedViewInput,
  command: EditView,
  args: (payload, id) => ({ params: { id }, payload }),
});
const filled = Form.filled(SavedViewInput);
const encoded = Form.filled(ViewConditions);
const RemoveButton = Action.make("RemoveButton", SavedViewId, {
  command: RemoveView,
  args: (id) => ({ params: { id } }),
});

type Typed = typeof SavedViewInput.Encoded;
type Asked = Typed["conditions"];
const isAsked = Schema.is(Schema.toEncoded(ViewConditions));
const decode = Schema.decodeOption(ViewConditions);

/** How many there are, as far as they are counted. */
export const countText = ({ format }: Wording, { search }: StaffTexts, count: number) =>
  count > mostInView ? search.atLeast(format.number(mostInView)) : format.number(count);

/** How something is compared, and what of it the address has: the name, and the value with a sign before it or without. */
interface Way {
  readonly operator: string;
  readonly name: string;
  readonly isNot: boolean;
}

/** Something that a list can be asked: how it can be compared, and with what. */
interface Condition {
  readonly label: string;
  readonly ways: Array.NonEmptyReadonlyArray<Way>;
  readonly says: "amount" | "day" | "text" | ReadonlyArray<{ readonly value: string; readonly label: string }>;
}

/** What the parts of a filter ask, one by one. Whether the list can leave something out is known by what it understands. */
const conditionsOf = (
  words: Wording,
  { views: { operators } }: StaffTexts,
  parts: ReadonlyArray<Part>,
  takes: (name: string, value: string) => boolean,
): ReadonlyArray<Condition> => {
  const { common, document } = words.messages;
  return Array.flatMap(parts, (part) =>
    Part.match(part, {
      Text: ({ name }): ReadonlyArray<Condition> => [
        { label: common.search, ways: [{ operator: operators.holds.yes, name, isNot: false }], says: "text" },
      ],
      Day: ({ label, name }): ReadonlyArray<Condition> => [
        { label, ways: [{ operator: operators.is.yes, name, isNot: false }], says: "day" },
      ],
      Span: ({ from, label, until }): ReadonlyArray<Condition> => [
        {
          label,
          ways: [
            { operator: operators.days.from, name: from.name, isNot: false },
            { operator: operators.days.until, name: until.name, isNot: false },
          ],
          says: "day",
        },
      ],
      Amount: ({ currencies: sold, from, label, name, until }): ReadonlyArray<Condition> => [
        {
          label: document.currency,
          ways: [{ operator: operators.is.yes, name, isNot: false }],
          says: currencyChoices(words, sold),
        },
        {
          label,
          ways: [
            { operator: operators.amounts.from, name: from.name, isNot: false },
            { operator: operators.amounts.until, name: until.name, isNot: false },
          ],
          says: "amount",
        },
      ],
      Choice: ({ label, name, options }): ReadonlyArray<Condition> =>
        Array.match(options, {
          onEmpty: () => [],
          onNonEmpty: ([{ value }]) => [
            {
              label,
              ways: [
                { operator: operators.is.yes, name, isNot: false },
                ...(takes(name, written({ allBut: value })) ? [{ operator: operators.is.no, name, isNot: true }] : []),
              ],
              says: options,
            },
          ],
        }),
      Order: (): ReadonlyArray<Condition> => [],
      Lasting: (): ReadonlyArray<Condition> => [],
    }),
  );
};

/** What the list is asked with one of them. */
interface Row {
  readonly condition: Condition;
  readonly way: Way;
  readonly value: string;
}

/** What one of them says at first, if it is compared in this way. */
const begun = (condition: Condition, way: Way): Row => {
  const { says } = condition;
  return {
    condition,
    way,
    value: typeof says !== "string" ? (says[0]?.value ?? "") : says === "amount" ? `${noNumber}` : "",
  };
};

/** A value or a name with the sign, if what is asked for is left out. */
const signed = ({ isNot }: Way, text: string) => (isNot ? written({ allBut: text }) : text);

/** By what a way is told from the others of a condition. */
const keyOf = (way: Way) => signed(way, way.name);

/** What it is asked with one of them, as far as the form can show that. A product that nobody has any more is no choice. */
const rowsIn = ({ filter }: Asked, conditions: ReadonlyArray<Condition>): ReadonlyArray<Row> =>
  Array.flatMap(Record.toEntries<string, unknown>({ ...filter }), ([name, found]) => {
    const said = globalThis.String(found);
    return Array.flatMap(conditions, (condition) =>
      Array.flatMap(condition.ways, (way): ReadonlyArray<Row> => {
        const { says } = condition;
        if (way.name !== name) return [];
        if (typeof says === "string") return [{ condition, way, value: said }];
        return Array.flatMap(says, ({ value }) => (signed(way, value) === said ? [{ condition, way, value }] : []));
      }),
    );
  });

/** The same list with these in place of what it is asked with any of them. What else it is asked stays. */
const asking = (asked: Asked, conditions: ReadonlyArray<Condition>, rows: ReadonlyArray<Row>): Asked => {
  const names = Array.map(rowsIn(asked, conditions), ({ way }) => way.name);
  const rest = Record.filter<string, unknown>({ ...asked.filter }, (_, name) => !Array.contains(names, name));
  const emptied: unknown = { ...asked, filter: rest };
  return Array.reduce(rows, isAsked(emptied) ? emptied : asked, (now, { value, way }) =>
    pipe(
      // An address has numbers as texts, and a filter has them as they are.
      [signed(way, value), Number(value)],
      Array.map((said): unknown => ({ ...now, filter: { ...now.filter, [way.name]: said } })),
      Array.findFirst(isAsked),
      Option.getOrElse(() => now),
    ),
  );
};

/** How many entries a view would have. */
const Matches = Html.component({
  name: "Matches",
  /** Null while a condition still lacks its value. */
  props: Schema.Struct({ conditions: Schema.NullOr(ViewConditions) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    matches: {
      query: CountMatches,
      args: ({ props: { conditions } }) => (conditions === null ? undefined : { payload: conditions }),
      debounce: "400 millis",
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { texts, words } = h.reads;
    return h.div.attr("role", "status").children(
      Facts(h, [
        [
          texts.views.matches,
          h.strong(
            Option.match(
              Option.filter(AsyncResult.value(h.queries.matches), () => h.props.conditions !== null),
              { onNone: () => "–", onSome: ({ count }) => countText(words, texts, count) },
            ),
          ),
        ],
      ]),
    );
  },
});

/** One of the views that a list has by itself. */
const Tab = Schema.Struct({
  label: Schema.String,
  count: Schema.optional(Schema.String),
  isCurrent: Schema.Boolean,
  href: Schema.String,
});

const Message = UiSchema.TaggedEnum({
  Saved: { conditions: Schema.toEncoded(ViewConditions) },
  Removed: {},
});

export const SavedViews = Html.component({
  name: "SavedViews",
  props: Schema.Struct({
    /** What the views of the list are called together. */
    label: Schema.String,
    tabs: Schema.Array(Tab),
    list: ViewedList,
    /** Another list that is shown under the same title. The views of both stand side by side. */
    other: Schema.optionalKey(ViewedList),
    /** What the list is asked now, or null beside something else that belongs to it. */
    asked: Schema.NullOr(ViewConditions),
    /** What it can be asked. */
    parts: Schema.Array(Part),
    /** How the tickets are shown, which the views keep. */
    as: Schema.optionalKey(Schema.Literal("table")),
    /** The view whose form is open, if one is. */
    saving: Schema.UndefinedOr(Schema.Union([Schema.Literal("new"), SavedViewId])),
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    views: { query: ListViews, args: ({ props: { list } }) => ({ query: { list } }) },
    others: {
      query: ListViews,
      args: ({ props: { other } }) => (other === undefined ? undefined : { query: { list: other } }),
    },
    roles: {
      query: ListRoleNames,
      args: ({ props: { saving }, reads: { visit } }) =>
        saving !== undefined && visit.may("settings.change") ? {} : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: {
      Saved: ($, { conditions }) =>
        Option.match(
          Option.flatMap(decode(conditions), (asked) => going(addressOf(asked, Struct.pick($.props, ["as"])))),
          {
            onNone: () => $.model,
            onSome: (go) => $.run(go),
          },
        ),
      Removed: ($) =>
        Option.match(
          Option.flatMap(Array.head($.props.tabs), ({ href }) => going(href)),
          {
            onNone: () => $.model,
            onSome: (go) => $.run(go),
          },
        ),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { views: own } = texts;
      const { as, asked, label, parts, saving, tabs } = h.props;
      const views = Array.flatMap([h.queries.views, h.queries.others], (found) =>
        Option.getOrElse(AsyncResult.value(found), Array.empty<SavedViewEntry>),
      );
      const roles = Option.getOrElse(AsyncResult.value(h.queries.roles), Array.empty);
      const isShown = ({ conditions }: SavedViewEntry) => Equal.equals(conditions, asked);
      const shown = Array.findFirst(views, isShown);
      const mayShare = visit.may("settings.change");
      const inputs = (form: Fields.Parts<Typed>, back: string) => {
        const fields = Fields.of(h, words, form, "rows");
        const conditions = fields.cell("conditions");
        const possible = conditionsOf(words, texts, parts, (name, value) =>
          isAsked({ ...conditions.value, filter: { ...conditions.value.filter, [name]: value } }),
        );
        const { kind, role } = readerCells(fields.cell("reader"), roles);
        const rows: Form.Cell<ReadonlyArray<Row>, Typed> = {
          path: `${conditions.path}.filter`,
          value: rowsIn(conditions.value, possible),
          set: (next) => conditions.set(asking(conditions.value, possible, next)),
        };
        /** Each of them once, in a way in which nothing asks it yet. */
        const free = Array.flatMap(possible, (condition) =>
          Array.match(
            Array.filter(condition.ways, ({ name }) => !(name in conditions.value.filter)),
            { onEmpty: () => [], onNonEmpty: ([way]) => [{ condition, way }] },
          ),
        );
        const others = Record.keys<string, unknown>({ ...asking(conditions.value, possible, []).filter });

        /** The currency that the filter has now, or the one that is meant without any. */
        const currency = pipe(
          Array.findFirst(parts, Part.guards.Amount),
          Option.flatMap((part) => {
            const chosen = Array.findFirst(rows.value, ({ way }) => way.name === part.name);
            return currencyOf({
              ...part,
              value: Option.getOrElse(
                Option.map(chosen, ({ value }) => value),
                () => part.currencies[0]?.code,
              ),
            });
          }),
        );

        const row = (cell: Form.Cell<Row, Typed>) => {
          const { condition, value, way } = cell.value;
          const { says, ways } = condition;
          const open = Array.filter(ways, ({ name }) => name === way.name || !(name in conditions.value.filter));
          // What is wrong with it is told where it stands in the filter.
          const compared = { ...Form.at(cell, "value"), path: `${rows.path}.${way.name}` };
          const labelled = { label: own.value };
          /** Another one that somebody has picked by what it is called here. */
          const picking =
            <A>(among: ReadonlyArray<A>, nameOf: (one: A) => string, put: (one: A) => Row) =>
            (picked: string) =>
              Option.match(
                Array.findFirst(among, (one) => nameOf(one) === picked),
                { onNone: () => form.whole.value, onSome: (one) => cell.set(put(one)) },
              );
          return h.div.class("condition condition-short").children(
            fields.select(
              {
                path: `${cell.path}.condition`,
                value: ways[0].name,
                set: picking(
                  free,
                  (one) => one.condition.ways[0].name,
                  (one) => begun(one.condition, one.way),
                ),
              },
              {
                label: own.condition,
                isDemanded: true,
                options: Array.flatMap(possible, (each) =>
                  each === condition || Array.some(free, (one) => one.condition === each)
                    ? [{ value: each.ways[0].name, label: each.label }]
                    : [],
                ),
              },
            ),
            fields.select(
              {
                path: `${cell.path}.way`,
                value: keyOf(way),
                set: picking(open, keyOf, (other) => ({ condition, way: other, value })),
              },
              {
                label: own.operator,
                isDemanded: true,
                options: Array.map(open, (one) => ({ value: keyOf(one), label: one.operator })),
              },
            ),
            says === "text"
              ? fields.text(compared, labelled)
              : says === "day"
                ? fields.day(compared, labelled)
                : says === "amount"
                  ? Option.match(currency, {
                      onNone: () => null,
                      onSome: (unit) =>
                        fields.amount(
                          {
                            path: compared.path,
                            value: Number(compared.value),
                            set: (amount) => compared.set(`${amount}`),
                          },
                          unit,
                          labelled,
                        ),
                    })
                  : fields.select(compared, { ...labelled, options: says }),
          );
        };

        return fields.form(
          fields.text(fields.cell("name"), { label: own.name }),
          fields.added(
            rows,
            { label: own.conditions, entry: row },
            Option.match(Array.head(free), {
              onNone: () => null,
              onSome: ({ condition, way }) => h.div(fields.changes(own.more, Form.added(rows, begun(condition, way)))),
            }),
          ),
          Array.some(others, (name) => name !== "order") && h.p.class("small faint").children(own.others),
          Matches(h, { props: { conditions: Option.getOrNull(decode(conditions.value)) } }),
          mayShare &&
            h.div.class("stack").children(
              fields.radios(kind, {
                label: own.readers,
                options: Array.map(ReaderKind.literals, (value) => ({ value, label: own.reader[value] })),
              }),
              Option.isSome(role) &&
                fields.select(role.value, {
                  label: own.role,
                  options: Array.map(roles, ({ id, name }) => ({ value: id, label: name })),
                }),
            ),
          fields.checkbox(fields.cell("isWatched"), { label: own.watch, hint: own.watchHint }),
          fields.finish(words.messages.common.save, back),
        );
      };

      const isNew = saving === "new";
      const opened = Option.getOrNull(Array.findFirst(views, ({ id, mayChange }) => id === saving && mayChange));
      return h.div.class("as-is").children(
        Views(h, label, [
          ...Array.map(tabs, (tab) => ({ ...tab, isCurrent: tab.isCurrent && Option.isNone(shown) })),
          ...Array.map(views, (view) => ({
            key: view.id,
            label: view.name,
            count: countText(words, texts, view.count),
            isCurrent: isShown(view),
            href: addressOf(view.conditions, { as }),
          })),
          ...(asked === null
            ? []
            : [
                pipe(
                  Option.filter(shown, ({ mayChange }) => mayChange),
                  Option.match({
                    onNone: () => ({
                      icon: "add" as const,
                      label: own.save,
                      href: addressOf(asked, { as, saving: "new" }),
                      isCurrent: false,
                    }),
                    onSome: ({ id }) => ({
                      icon: "edit" as const,
                      label: own.edit,
                      href: addressOf(asked, { as, saving: id }),
                      isCurrent: false,
                    }),
                  }),
                ),
              ]),
        ]),
        Front(h, {
          props: { title: isNew ? own.add : opened === null ? null : own.edit, name: "saving" },
          slots: {
            // Whoever may see a list may keep views of it.
            form: Rights(h, {
              props: {},
              view: () =>
                h.div
                  .key(saving ?? "none")
                  .class("stack")
                  .children(
                    isNew && asked !== null
                      ? AddForm(h, {
                          props: {
                            subject: null,
                            initial: {
                              name: "",
                              conditions: encoded(asked),
                              reader: { _tag: "Self" },
                              isWatched: false,
                            },
                          },
                          onEmit: { Sent: ({ values: { conditions } }) => Message.Saved({ conditions }) },
                          view: (form) => inputs(form, addressOf(asked, { as })),
                        })
                      : null,
                    opened !== null &&
                      EditForm(h, {
                        props: { subject: opened.id, initial: filled(opened) },
                        onEmit: { Sent: ({ values: { conditions } }) => Message.Saved({ conditions }) },
                        view: (form) => inputs(form, addressOf(opened.conditions, { as })),
                      }),
                    opened !== null &&
                      RemoveButton(h, {
                        props: {
                          subject: opened.id,
                          label: words.messages.common.remove,
                          look: "text",
                          doubt: { question: own.question(opened.name), consequence: own.consequence },
                        },
                        onEmit: { Done: () => Message.Removed() },
                      }),
                  ),
            }),
          },
        }),
      );
    },
  })
  .pipe(
    Component.provide([
      ListViews.layer,
      ListRoleNames.layer,
      CountMatches.layer,
      AddView.layer,
      EditView.layer,
      RemoveView.layer,
    ]),
  );
