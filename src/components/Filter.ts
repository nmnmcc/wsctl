/**
 * What narrows a list down: a field to search in, and a field for each choice.
 * It stands in the address, so that the result can be linked and reloaded, and
 * takes effect at once. Where there is little room, a button opens the choices.
 */
import { Array, Effect, Equal, Option, Record, Schema, Stream, Struct } from "effect";
import { Command, Component, Subscription, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import { type AllBut, written } from "#domain/AllBut";
import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { Currency } from "#domain/Money";
import { inAddress, type Sorting } from "#domain/Page";
import { SpanName, usualSpans } from "#domain/Spans";

import { Button, IconButton } from "./Button.ts";
import { Input, SearchInput, Select } from "./Control.ts";
import { Choose } from "./Rereading.ts";
import { Lasting, PatchAddress } from "./Searching.ts";
import { Words } from "./Words.ts";

const about = { label: Schema.String, name: Schema.String, value: Schema.UndefinedOr(Schema.String) };
const Day = Schema.Struct({ name: Schema.String, value: Schema.UndefinedOr(CalendarDate) });
const Limit = Schema.Struct({ name: Schema.String, value: Schema.UndefinedOr(Amount) });

/** A part of a filter. Its name is the one in the search of the route. */
export const Part = Schema.TaggedUnion({
  Text: about,
  Day: {
    label: Schema.String,
    ...Day.fields,
    /** The one that counts without a choice, if it is known. */
    usual: Schema.UndefinedOr(CalendarDate),
  },
  /** The days between two, one of the usual spans or any. */
  Span: {
    label: Schema.String,
    from: Day,
    until: Day,
    /** The usual span that is meant without a choice, if that is not every day. */
    none: Schema.UndefinedOr(SpanName),
  },
  /** What something comes to in one of the currencies, between two amounts or beyond one. */
  Amount: {
    ...about,
    from: Limit,
    until: Limit,
    /** Those that there are, and first the one that is meant without a choice. */
    currencies: Schema.Array(Currency),
  },
  Choice: {
    ...about,
    options: Schema.Array(Schema.Struct({ value: Schema.String, label: Schema.String })),
    /** What is shown without a choice, if that is not everything. */
    none: Schema.UndefinedOr(Schema.String),
    /** The option that counts without a choice, if there is one. */
    usual: Schema.UndefinedOr(Schema.String),
    /** Whether a view above the filter asks it. It is not cleared with the rest, or the view would be another one. */
    isOfView: Schema.Boolean,
  },
  /** Something that the reader has chosen for every page, such as a currency. There is always one, so that it is never cleared. */
  Lasting: {
    label: Schema.String,
    choice: Lasting,
    value: Schema.String,
    options: Schema.Array(Schema.Struct({ value: Schema.String, label: Schema.String })),
  },
  /** The order that the list is in. On a wide screen the heads of its columns have that, if it has any. */
  Order: {
    now: Schema.String,
    columns: Schema.Array(Schema.Struct({ by: Schema.String, label: Schema.String })),
    hasHeads: Schema.Boolean,
  },
});
export type Part = typeof Part.Type;

interface Entry {
  readonly name: string;
  readonly value: string | number | undefined;
}

/** What the address has of it that leaves something out of the list: one name, or those for the ends of a span as well. */
const entriesOf = Part.match({
  Text: (part): ReadonlyArray<Entry> => [part],
  Day: (part): ReadonlyArray<Entry> => [part],
  Span: ({ from, until }): ReadonlyArray<Entry> => [from, until],
  Amount: ({ from, until, ...currency }): ReadonlyArray<Entry> => [currency, from, until],
  Choice: (part): ReadonlyArray<Entry> => [part],
  Lasting: (): ReadonlyArray<Entry> => [],
  Order: (): ReadonlyArray<Entry> => [],
});

/** What of it is cleared. */
const clearedOf = (part: Part) => (part._tag === "Choice" && part.isOfView ? [] : entriesOf(part));

/** Whether the address says something of it. */
export const isSaid = (part: Part): boolean => Array.some(entriesOf(part), ({ value }) => value !== undefined);

interface Named<A extends string> {
  readonly label: string;
  readonly name: string;
  readonly value: A | undefined;
}

export const FilterText = (named: Named<string>): Part => ({ _tag: "Text", ...named });

export const FilterDay = ({ usual, ...named }: Named<CalendarDate> & { readonly usual?: CalendarDate }): Part => ({
  _tag: "Day",
  usual,
  ...named,
});

type Span = Extract<Part, { readonly _tag: "Span" }>;

export const FilterSpan = ({
  none,
  ...span
}: Pick<Span, "from" | "label" | "until"> & { readonly none?: SpanName }): Part => ({
  _tag: "Span",
  none,
  ...span,
});

export const FilterAmount = (amount: Omit<Extract<Part, { readonly _tag: "Amount" }>, "_tag">): Part => ({
  _tag: "Amount",
  ...amount,
});

/** The currency in which its amounts are, as soon as somebody has chosen one or the address has an amount. */
export const currencyOf = ({
  currencies,
  from,
  until,
  value,
}: Pick<Extract<Part, { readonly _tag: "Amount" }>, "currencies" | "from" | "until" | "value">) =>
  value === undefined && from.value === undefined && until.value === undefined
    ? Option.none()
    : value === undefined
      ? Array.head(currencies)
      : Array.findFirst(currencies, ({ code }) => code === value);

export const FilterChoice = <A extends string>({
  none,
  usual,
  value,
  ...choice
}: Omit<Named<A>, "value"> & {
  /** A number is written like the choices. */
  readonly value: A | number | AllBut<A | number> | undefined;
  readonly options: ReadonlyArray<{ readonly value: A; readonly label: string }>;
  readonly none?: string;
  readonly usual?: A | AllBut<A>;
}): Part => ({
  _tag: "Choice",
  none,
  usual: usual === undefined ? undefined : written(usual),
  value: value === undefined || Equal.equals(value, usual) ? undefined : written(value),
  isOfView: false,
  ...choice,
});

export const FilterLasting = (lasting: Omit<Extract<Part, { readonly _tag: "Lasting" }>, "_tag">): Part => ({
  _tag: "Lasting",
  ...lasting,
});

/** The same choice below views, one of which asks it if that is the one that is shown. */
export const ofView = (isOfView: boolean, part: Part): Part => (part._tag === "Choice" ? { ...part, isOfView } : part);

/** The columns by which the list can be put in order, with their names, as far as whoever reads it has them. */
export const FilterOrder = <By extends string>(
  { now }: Sorting<By>,
  names: Readonly<Partial<Record<By, string>>>,
  hasHeads = true,
): Part => ({
  _tag: "Order",
  hasHeads,
  now: inAddress(now),
  columns: Array.flatMap(Record.toEntries<string, string | undefined>(names), ([by, label]) =>
    label === undefined ? [] : [{ by, label }],
  ),
});

const Message = UiSchema.TaggedEnum({
  Typed: { name: Schema.String, text: Schema.String },
  /** Nobody typed for a moment. */
  Rested: {},
  Chosen: {
    patch: Schema.Record(Schema.String, Schema.UndefinedOr(Schema.String)),
    byDays: Schema.NullOr(Schema.String),
  },
  ChosenForAll: { choice: Lasting, value: Schema.String },
  /** Somebody wants to choose the days of a span one by one. */
  WantedDays: { name: Schema.String },
  Unfolded: {},
  Emptied: {},
});

/** Without a choice nothing is in the address, so that no choice can ever be called like this. */
const anything = "";

/** Stands for days that somebody chooses one by one. */
const days = "days";

const given = (text: string) => (text === anything ? undefined : text);

/** The entries before the first one shown belong to another list. */
const narrow = (patch: Readonly<Record<string, string | undefined>>) =>
  PatchAddress.make({ patch: { before: undefined, ...patch }, isStep: false }).pipe(Command.asNoop);

const Bar = Html.component({
  name: "Filter",
  props: Schema.Struct({
    parts: Schema.Array(Part),
    /** Whether it stands above a list with little room: the first two beside each other, and all of them open. */
    isBrief: Schema.Boolean,
  }),
  model: Schema.Struct({
    /** What is in a field, and not in the address yet. */
    typed: Schema.NullOr(Schema.Struct({ name: Schema.String, text: Schema.String })),
    /** Whether the choices are shown where there is little room. */
    isUnfolded: Schema.Boolean,
    /** The span whose days are chosen one by one, even if they are those of a usual one. */
    byDays: Schema.NullOr(Schema.String),
  }),
  message: Message,
  reads: { words: Words },
})
  .make({
    init: () => ({ typed: null, isUnfolded: false, byDays: null }),
    update: ($, message) => {
      return Message.match(message, {
        Typed: (typed) => $.evolve({ typed: () => typed }),
        Rested: () => {
          const { typed } = $.model;
          if (typed === null) return $.model;
          const { name, text } = typed;
          const limited = Array.findFirst(
            Array.filter($.props.parts, Part.guards.Amount),
            ({ from, until }) => from.name === name || until.name === name,
          );
          const said = Option.match(limited, {
            onNone: () => Option.some(given(text)),
            // What is no amount stays in the field, and the list as it is.
            onSome: (part) =>
              text === anything
                ? Option.some(undefined)
                : Option.flatMap(currencyOf(part), ({ decimals }) =>
                    $.reads.words.format.parseAmount(text, decimals).pipe(
                      Option.filter((amount) => amount >= 0),
                      Option.map(globalThis.String),
                    ),
                  ),
          });
          return Option.match(said, {
            onNone: () => $.model,
            onSome: (value) => $.evolve({ typed: () => null }).run(narrow({ [name]: value })),
          });
        },
        Chosen: ({ byDays, patch }) => $.evolve({ byDays: () => byDays }).run(narrow(patch)),
        ChosenForAll: (chosen) => $.run(Choose.make(chosen).pipe(Command.asNoop)),
        WantedDays: ({ name }) => $.evolve({ byDays: () => name }),
        Unfolded: () => $.evolve({ isUnfolded: (isUnfolded) => !isUnfolded }),
        Emptied: () =>
          $.evolve({ typed: () => null, byDays: () => null }).run(
            narrow(
              Record.fromEntries(
                Array.map(Array.flatMap($.props.parts, clearedOf), ({ name }) => [name, undefined] as const),
              ),
            ),
          ),
      });
    },
    subscriptions: ({ model: { typed } }) => [
      typed !== null &&
        Subscription.make("resting", [typed.name, typed.text], () =>
          Stream.fromEffect(Effect.as(Effect.sleep("300 millis"), Message.Rested())),
        ),
    ],
    view: (h, { byDays, isUnfolded, typed }) => {
      const { isBrief, parts } = h.props;
      const texts = Array.filter(parts, Part.guards.Text);
      const { format, messages, today } = h.reads.words;
      const { common } = messages;
      const field = (name: string, label: string) => ({ id: h.id(name), name, label, isRequired: false });
      const named = <C extends View.Content<typeof Message.Type>>(name: string, label: string, control: C) =>
        h.div
          .key(name)
          .class("field")
          .children(h.label.class("field-label").attr("for", h.id(name)).children(label), control);

      /** The choices, of which the first one lets everything through. */
      const choice = (
        name: string,
        label: string,
        {
          none,
          options,
          usual,
          value = anything,
        }: Partial<Pick<typeof Part.cases.Choice.Type, "none" | "usual" | "value">> &
          Pick<typeof Part.cases.Choice.Type, "options">,
        pick: (value: string | undefined) => typeof Message.Type,
      ) =>
        named(
          name,
          label,
          Select(h, {
            ...field(name, label),
            value,
            options: [
              {
                value: anything,
                label: Option.match(
                  Array.findFirst(options, (option) => option.value === usual),
                  { onNone: () => none ?? common.any, onSome: Struct.get("label") },
                ),
              },
              ...Array.flatMap(options, (option) => [
                ...(option.value === usual ? [] : [option]),
                // A view can leave something out, and then that is a choice as well.
                ...(written({ allBut: option.value }) === value ? [{ value, label: common.allBut(option.label) }] : []),
              ]),
            ],
            onPick: (picked) => pick(given(picked)),
          }),
        );

      /** One end of what amounts lie between. */
      const limit = (what: string, edge: typeof Limit.Type, currency: Currency) =>
        named(
          edge.name,
          what,
          Input(h, {
            ...field(edge.name, what),
            inputMode: "decimal",
            unit: currency.code,
            value:
              typed?.name === edge.name
                ? typed.text
                : edge.value === undefined
                  ? ""
                  : format.amount({ amount: edge.value, currency }),
            onUpdate: (text) => Message.Typed({ name: edge.name, text }),
          }),
        );

      /** Without a choice, the day stands there that counts then. */
      const day = (label: string, { name, value }: typeof Day.Type, usual?: CalendarDate) =>
        named(
          name,
          label,
          Input(h, {
            ...field(name, label),
            type: "date",
            value: value ?? usual ?? "",
            onUpdate: (picked) => Message.Chosen({ patch: { [name]: given(picked) }, byDays }),
          }),
        );

      const part = Part.match({
        Text: ({ label, name, value }) =>
          h.div
            .key(name)
            .class("field filter-text")
            .children(
              // One field needs no other name than what it is for. Of several, each says what it looks for.
              h.span
                .class("field-label")
                .attr("aria-hidden", "true")
                .children(texts.length > 1 ? label : common.search),
              SearchInput(h, {
                label,
                name,
                value: typed?.name === name ? typed.text : (value ?? ""),
                onUpdate: (text) => Message.Typed({ name, text }),
              }),
            ),
        Day: ({ label, usual, ...each }) => day(label, each, usual),
        Span: ({ from, label, none, until }) => {
          const usual = usualSpans(today);
          const isAsked = from.value !== undefined || until.value !== undefined;
          const chosen = Array.findFirst(
            SpanName.literals,
            (name) => usual[name].from === from.value && usual[name].until === until.value,
          );
          const isByDays = byDays === from.name || (isAsked && Option.isNone(chosen));
          return [
            choice(
              `${from.name}-span`,
              label,
              {
                value: isByDays ? days : Option.getOrUndefined(chosen),
                none: none === undefined ? undefined : common.spans.names[none],
                options: [
                  ...Array.flatMap(SpanName.literals, (value) =>
                    value === none ? [] : [{ value, label: common.spans.names[value] }],
                  ),
                  { value: days, label: common.spans.byDays },
                ],
              },
              (value) => {
                if (value === days) return Message.WantedDays({ name: from.name });
                const span = Option.map(
                  Array.findFirst(SpanName.literals, (name) => name === value),
                  (name) => usual[name],
                );
                return Message.Chosen({
                  patch: Option.match(span, {
                    onNone: () => ({ [from.name]: undefined, [until.name]: undefined }),
                    onSome: (those) => ({ [from.name]: those.from, [until.name]: those.until }),
                  }),
                  byDays: null,
                });
              },
            ),
            isByDays && day(common.spans.from, from),
            isByDays && day(common.spans.until, until),
          ];
        },
        Amount: ({ currencies, from, label, name, until, value }) => {
          const chosen = currencyOf({ currencies, from, until, value });
          return [
            choice(
              name,
              label,
              {
                value: Option.getOrUndefined(Option.map(chosen, ({ code }) => code)),
                options: Array.map(currencies, ({ code }) => ({ value: code, label: code })),
              },
              // Amounts of one currency say nothing in another one.
              (code) =>
                Message.Chosen({ patch: { [name]: code, [from.name]: undefined, [until.name]: undefined }, byDays }),
            ),
            ...Option.match(chosen, {
              onNone: () => [],
              onSome: (currency) => [
                limit(common.amounts.least, from, currency),
                limit(common.amounts.most, until, currency),
              ],
            }),
          ];
        },
        Choice: ({ label, name, none, options, usual, value }) =>
          choice(name, label, { none, options, usual, value }, (picked) =>
            Message.Chosen({ patch: { [name]: picked }, byDays }),
          ),
        Lasting: ({ choice: name, label, options, value }) =>
          named(
            name,
            label,
            Select(h, {
              ...field(name, label),
              value,
              options,
              onPick: (picked) => Message.ChosenForAll({ choice: name, value: picked }),
            }),
          ),
        Order: ({ columns, hasHeads, now }) =>
          named(
            "order",
            common.order.label,
            Select(h, {
              ...field("order", common.order.label),
              value: now,
              options: Array.flatMap(columns, ({ by, label }) => [
                { value: inAddress({ by, isDescending: false }), label: common.order.ascending(label) },
                { value: inAddress({ by, isDescending: true }), label: common.order.descending(label) },
              ]),
              onPick: (order) => Message.Chosen({ patch: { order }, byDays }),
            }),
          ).class(hasHeads && "filter-order"),
      });
      const others = Array.filter(parts, ({ _tag }) => _tag !== "Text");
      const isAlone = Array.isReadonlyArrayEmpty(texts) || Array.isReadonlyArrayEmpty(others);
      const isNarrowed = Array.some(Array.flatMap(parts, clearedOf), ({ value }) => value !== undefined);
      const beginning = Option.filter(
        Array.findFirst(parts, (one) => one._tag !== "Order"),
        () => isBrief || Array.isReadonlyArrayEmpty(texts),
      );
      return (
        h.div
          .class("filter", isBrief && "filter-brief")
          // The main search of a page has no name. Others may stand beside one another, and say by what they narrow.
          .attrs({ role: "search", "aria-label": Option.getOrUndefined(beginning)?.label })
          .children(
            h.div
              .class("filter-fields")
              .attr("data-open", isUnfolded || isAlone || isBrief ? "" : undefined)
              .children(
                ...Array.map(texts, part),
                !isAlone &&
                  !isBrief &&
                  h.div
                    .class("filter-more")
                    .children(
                      IconButton(h, { icon: "filter", label: common.filter, onPress: Message.Unfolded() }).attr(
                        "aria-expanded",
                        `${isUnfolded}`,
                      ),
                    ),
                ...Array.map(others, part),
                // A field on its own is emptied itself.
                isNarrowed &&
                  parts.length > 1 &&
                  h.div
                    .class("filter-end")
                    .children(Button(h, { label: common.clearAll, look: "text", onPress: Message.Emptied() })),
              ),
          )
      );
    },
  })
  .pipe(Component.provide([PatchAddress.layer, Choose.layer]));

/** Parts that do not apply are left out. */
export const Filter = <M>(h: Html.H<M>, ...parts: ReadonlyArray<Part | false>) =>
  Bar(h, { props: { parts: Array.filter(parts, (part) => part !== false), isBrief: false } });

/** The same above a list with little room, with those parts that matter there. */
export const BriefFilter = <M>(h: Html.H<M>, ...parts: ReadonlyArray<Part | false>) => {
  const shown = Array.filter(parts, (part) => part !== false);
  // Lists beside each other have one each, which are told apart by what they begin with.
  const [first] = Array.flatMap(shown, clearedOf);
  return Bar(h, { key: first?.name ?? "", props: { parts: shown, isBrief: true } });
};
