/**
 * Lists that people work with. A page says what is in the rows and by what they
 * can be put in order; the table, the order in the address, the boxes and the
 * keys follow from that. The first column is the way to what the row is about.
 */
import { Array, Effect, Option, pipe, Predicate, Schema, type Scope, Struct } from "effect";
import { Command, Component, Renderer, UiSchema, type View } from "effect/ui";
import { Html, HtmlCommand, HtmlKeyboard, HtmlSubscription } from "effect/ui/html";

import type { Money } from "#domain/Money";
import type { Sorting } from "#domain/Page";

import { BareCheck } from "./Control.ts";
import { Fitting } from "./Fitting.ts";
import { Icon } from "./Icon.ts";
import { IsBeside, opening } from "./Panes.ts";
import { PartLink } from "./Record.ts";
import { PatchAddress, staying } from "./Searching.ts";
import { Chosen, Chose } from "./Several.ts";
import { Empty, Stated, type Way } from "./Show.ts";
import { ownLeast, roomFor } from "./Table.ts";
import { Totals } from "./Totals.ts";
import type { Wording } from "./Words.ts";

const Message = UiSchema.TaggedEnum({
  /** A row has got the focus, or something in it. */
  Reached: { id: Schema.String },
  /** Someone comes from elsewhere on the page. */
  Entered: {},
  /** Someone goes on from the row that is open beside the list, from wherever they are on the page. */
  Turned: { to: Schema.Literals(["previous", "next"]) },
  /** Someone goes on from the row with the focus. */
  Moved: { to: Schema.Literals(["first", "previous", "next", "last"]) },
  Settled: {},
  /** The row with the focus is chosen, or is not any more. */
  Toggled: {},
  /** All from the row that was chosen last to the one with the focus are chosen. */
  Extended: {},
  /** What is chosen is given to somebody, or the row with the focus if nothing is. */
  Assigned: {},
  Chose: { ids: Schema.Array(Schema.String) },
  Sorted: { order: Schema.String },
  /** What a row is about is shown beside the list. */
  Opened: { id: Schema.String },
});
type Message = typeof Message.Type;

type H = Html.H<Message>;
/** What a cell shows. It has no controls, as what can be done with a row is on its page or in the bar. */
type Shown = View.Content<Message> | string | null;

export interface Column<A, By> {
  readonly name: string;
  readonly cell: (h: H, row: A) => Shown;
  /** By what the list is put in order once someone presses the head of the column. */
  readonly by?: By;
  /** Numbers stand at the end, so that their digits are below each other. */
  readonly isNumber?: boolean;
  /** One word, which is never broken. */
  readonly isShort?: boolean;
  /** It stands beside the name of its row on a narrow screen, where otherwise the last column does. */
  readonly isBeside?: boolean;
  /** Whether it says of a row what stands beside its name too. A block on a narrow screen has that once. */
  readonly isSaid?: (row: A) => boolean;
  /** How many letters it needs beside each other, where that is not what is usual. */
  readonly room?: number;
}

/** What some rows belong to, such as the customer of some invoices. */
export interface Group {
  readonly id: string;
  readonly name: string;
  readonly href: string;
  /** What there is to know of it. */
  readonly facts: ReadonlyArray<string>;
  /** What there is elsewhere that belongs to it. */
  readonly leads?: ReadonlyArray<{ readonly name: string; readonly value: string; readonly href: string }>;
  /** What the last column comes to in its rows, and in those that are not shown. */
  readonly sum: string;
}

type Draw = (h: H, chosen: ReadonlyArray<string> | null) => View.Content<Message, Scope.Scope>;

const Row = Html.ref("Row", "a");

const Here = Html.ref("Here", "span");
const Sight = UiSchema.TaggedEnum({ Seen: {} });

/** Scrolls the list to the row that is open beside it, whoever opened that. A list can be longer than the window. */
const InSight = Html.component({
  name: "InSight",
  props: Schema.Struct({}),
  model: Schema.Null,
  message: Sight,
}).make({
  init: ($) => $.set(null).run(HtmlCommand.scrollIntoView(Here, () => Sight.Seen(), { block: "nearest" })),
  update: { Seen: () => null },
  parts: (p) => ({ name: p.part("span", (b) => b.ref(Here)) }),
});

/** The keys of a list. Those that it has no use for are left to what is open beside it. */
const keysOf = ({ canAssign, canChoose }: { readonly canAssign: boolean; readonly canChoose: boolean }) =>
  HtmlKeyboard.shortcuts([
    { key: "ArrowDown", message: Message.Moved({ to: "next" }), repeat: true },
    { key: "ArrowUp", message: Message.Moved({ to: "previous" }), repeat: true },
    { key: "j", message: Message.Moved({ to: "next" }), repeat: true },
    { key: "k", message: Message.Moved({ to: "previous" }), repeat: true },
    { key: "Home", message: Message.Moved({ to: "first" }) },
    { key: "End", message: Message.Moved({ to: "last" }) },
    ...(canChoose
      ? [
          { key: "x", message: Message.Toggled() },
          { key: "X", shift: true, message: Message.Extended() },
        ]
      : []),
    ...(canAssign ? [{ key: "a", message: Message.Assigned() }] : []),
  ]);

const Knock = UiSchema.TaggedEnum({ Entered: {}, Turned: { to: Schema.Literals(["previous", "next"]) } });

/**
 * Hears the keys that lead into the list, wherever the focus is. It comes along, so that whoever goes on with other keys
 * does so from the row that they have reached.
 */
const Door = Html.component({
  name: "Door",
  /** Whether a row is open beside the list, from which they go on. */
  props: Schema.Struct({ isOpen: Schema.Boolean }),
  model: Schema.Null,
  message: Knock,
  events: Knock,
}).make({
  init: () => null,
  update: { Entered: ($) => $.emit(Knock.Entered()), Turned: ($, { to }) => $.emit(Knock.Turned({ to })) },
  subscriptions: ({ props: { isOpen } }) => [
    HtmlSubscription.shortcuts(
      isOpen
        ? [
            { key: "j", message: Knock.Turned({ to: "next" }), repeat: true },
            { key: "k", message: Knock.Turned({ to: "previous" }), repeat: true },
          ]
        : [{ key: "j", message: Knock.Entered() }],
    ),
  ],
  view: (h) => h.span.attr("hidden", ""),
});

/** Leads into the list. Of several lists on a page the first gets there, and the others find somebody in it. */
const Enter = Command.make(
  "EnterList",
  { args: { id: Schema.String } },
  Effect.fnUntraced(function* ({ id }) {
    const { lookup } = yield* Renderer.Refs;
    const row = yield* lookup(Row.at(id));
    if (Option.isSome(row) && (document.activeElement?.closest(".records") ?? null) === null) row.value.focus();
    return Message.Settled();
  }),
);

/** The rows, with the keys that lead through them. */
const Rows = Html.component({
  name: "Rows",
  props: Schema.Struct({
    ids: Schema.Array(Schema.String),
    /** Those that have a box. */
    choosable: Schema.Array(Schema.String),
    columns: Schema.Array(
      Schema.Struct({
        name: Schema.NullOr(Schema.String),
        isNumber: Schema.optionalKey(Schema.Boolean),
        room: Schema.optionalKey(Schema.Finite),
      }),
    ),
    /** The form in the address that gives to somebody what is chosen. */
    assign: Schema.optionalKey(Schema.String),
    /** The row that is open beside the list. Without that, nothing opens there. */
    open: Schema.optionalKey(Schema.NullOr(Schema.String)),
    draw: Schema.declare((draw): draw is Draw => Predicate.isFunction(draw)),
  }),
  /** The row with the focus, which place it has had, and the row that was chosen last. */
  model: Schema.Struct({ at: Schema.NullOr(Schema.String), place: Schema.Int, from: Schema.NullOr(Schema.String) }),
  message: Message,
  reads: { chosen: Chosen, isBeside: { provider: IsBeside, optional: true } },
})
  .make({
    init: () => ({ at: null, place: 0, from: null }),
    update: ($, message) => {
      const { assign, choosable, ids, open } = $.props;
      const { chosen } = $.reads;
      const { at, from } = $.model;
      const reached = at !== null && Array.contains(choosable, at) ? [at] : [];
      const goOn = (start: string | null | undefined, to: "first" | "last" | "next" | "previous") => {
        const last = ids.length - 1;
        const now = Option.getOrElse(
          Array.findFirstIndex(ids, (id) => id === start),
          () => -1,
        );
        const next = { first: 0, previous: Math.max(0, now - 1), next: Math.min(last, now + 1), last }[to];
        return Option.match(Array.get(ids, next), {
          onNone: () => $.model,
          onSome: (id) => {
            const moved = $.set($.model).run(HtmlCommand.focus(Row.at(id), () => Message.Settled()));
            return open === undefined ? moved : moved.run(opening(id));
          },
        });
      };
      return Message.match(message, {
        Reached: ({ id }) => ({ ...$.model, at: id, place: Math.max(0, ids.indexOf(id)) }),
        Entered: () =>
          Option.match(
            Option.orElse(
              Array.findFirst(ids, (id) => id === at),
              // Another one stands there once it is gone.
              () => Array.get(ids, Math.min($.model.place, ids.length - 1)),
            ),
            { onNone: () => $.model, onSome: (id) => $.set($.model).run(Enter.make({ id })) },
          ),
        Turned: ({ to }) => goOn(open, to),
        Moved: ({ to }) => goOn(at ?? open, to),
        Opened: ({ id }) => $.run(opening(id)),
        Settled: () => $.model,
        Toggled: () =>
          chosen === null || Array.isReadonlyArrayEmpty(reached)
            ? $.model
            : $.set({ ...$.model, from: at }).send(
                Chosen,
                Chose({
                  ids: Array.contains(chosen, at) ? Array.difference(chosen, reached) : Array.union(chosen, reached),
                }),
              ),
        Extended: () => {
          if (chosen === null) return $.model;
          const edges = Array.filter(ids, (id) => id === at || id === from);
          const between = pipe(
            ids,
            Array.dropWhile((id) => !Array.contains(edges, id)),
            Array.reverse,
            Array.dropWhile((id) => !Array.contains(edges, id)),
          );
          return $.set({ ...$.model, from: at }).send(
            Chosen,
            Chose({ ids: Array.union(chosen, Array.intersection(choosable, between)) }),
          );
        },
        Assigned: () => {
          if (assign === undefined || chosen === null) return $.model;
          const given = Array.isReadonlyArrayEmpty(chosen) ? reached : chosen;
          return Array.isReadonlyArrayEmpty(given)
            ? $.model
            : $.run(PatchAddress.make({ patch: { form: assign }, isStep: true }).pipe(Command.asNoop)).send(
                Chosen,
                Chose({ ids: given }),
              );
        },
        Chose: ({ ids: next }) =>
          $.set({
            ...$.model,
            from: Option.getOrElse(Array.last(Array.difference(next, chosen ?? [])), () => from),
          }).send(Chosen, Chose({ ids: next })),
        // Another order begins with its first entry.
        Sorted: ({ order }) =>
          $.run(PatchAddress.make({ patch: { order, before: undefined }, isStep: false }).pipe(Command.asNoop)),
      });
    },
    view: (h) =>
      h.div
        .class("records")
        .style(roomFor(h.props.columns, { hasTicks: h.reads.chosen !== null }))
        .onMount(Fitting())
        .on("keydown", keysOf({ canChoose: h.reads.chosen !== null, canAssign: h.props.assign !== undefined }), {
          preventDefault: true,
        })
        .children(
          h.props.draw(h, h.reads.chosen),
          // A list in an entry leaves the keys to the one that the entry is beside.
          (h.props.open !== undefined || h.reads.isBeside !== true) &&
            Door(h, {
              props: { isOpen: h.props.open !== undefined },
              onEmit: { Entered: () => Message.Entered(), Turned: ({ to }) => Message.Turned({ to }) },
            }),
        ),
  })
  .pipe(Component.provide(PatchAddress.layer));

/** The head of a column. A press on one by which the list can be put in order does that, and another turns it round. */
const Title = <By extends string>(
  h: H,
  { by, isNumber = false, name }: { readonly by?: By; readonly isNumber?: boolean; readonly name: string },
  sorting: Sorting<By> | undefined,
) => {
  const cell = h.th
    .key(name)
    .attr("scope", "col")
    .class(isNumber && "number");
  if (by === undefined || sorting === undefined) return cell.children(name);
  const { now, pressed } = sorting;
  const isNow = now.by === by;
  return cell.attr("aria-sort", isNow ? (now.isDescending ? "descending" : "ascending") : undefined).children(
    h.button
      .class("sorts")
      .attr("type", "button")
      .on("click", () => Message.Sorted({ order: pressed(by) }))
      .children(name, isNow && Icon(h, now.isDescending ? "down" : "up")),
  );
};

/** The rows of each group, in the order in which they are. */
const blocksOf = <A>(rows: Array.NonEmptyReadonlyArray<A>, group: (row: A) => Group) =>
  Array.map(
    Array.groupWith(rows, (one, other) => group(one).id === group(other).id),
    (members) => ({ id: group(members[0]).id, group: group(members[0]), rows: members }),
  );

/** Rows that have a page each. It stands within `Several`, which has what is chosen of them. */
export const List = <M, A extends { readonly id: string }, By extends string>(
  h: Html.H<M>,
  words: Wording,
  {
    about,
    add,
    assign,
    canChoose = () => true,
    columns: possible,
    empty,
    first,
    group,
    href,
    label,
    name,
    next,
    open,
    rows,
    sorting,
    title = name,
    total = [],
    totalName,
  }: {
    /** What the list is of, for screen readers. */
    readonly label: string;
    readonly rows: ReadonlyArray<A>;
    /** What a row is called. */
    readonly name: (row: A) => string;
    /** What stands for that where `about` says the rest of it. */
    readonly title?: (row: A) => string;
    /** The page of a row, unless whoever looks may not open it. */
    readonly href: (row: A) => string | null;
    /** Whether something can be done with it in the bar. Without that it has no box. */
    readonly canChoose?: (row: A) => boolean;
    /** The form in the address that gives to somebody what is chosen. A key opens it. */
    readonly assign?: string;
    /** The column of the names. */
    readonly first: Pick<Column<A, By>, "by" | "name">;
    /**
     * What a row belongs to. Rows of the same stand after each other and below that, and are chosen with it at once.
     */
    readonly group?: (row: A) => Group;
    /** What stands beside or below the name. */
    readonly about?: (h: H, row: A) => ReadonlyArray<Shown>;
    /** Unless another one says so, the last of them, an amount or a state, stands beside the name on a narrow screen. */
    readonly columns: ReadonlyArray<Column<A, By> | false>;
    /** What is done with a row next, such as to pay it: the way there, at the end of the row. */
    readonly next?: (row: A) => { readonly label: string; readonly href: string } | null;
    /** What is said when there are no rows. */
    readonly empty?: string;
    /** The way on when there are none. */
    readonly add?: Way | null;
    /** For a list that people can put in order. */
    readonly sorting?: Sorting<By>;
    /**
     * The row that is open beside the list, for one whose rows open there. It
     * opens as the rows are gone through, and the page stays as it is.
     */
    readonly open?: string | null | undefined;
    /** What the amounts in the last column come to in the whole list, of which these rows are a part. */
    readonly total?: ReadonlyArray<Money>;
    /** What the last row is called, if not the total. */
    readonly totalName?: string;
  },
) => {
  if (!Array.isReadonlyArrayNonEmpty(rows))
    return Empty(h, { text: empty ?? words.messages.common.nothing, add: add ?? null });
  const { several } = words.messages.common;
  const ids = Array.map(rows, Struct.get("id"));
  const choosable = Array.map(Array.filter(rows, canChoose), Struct.get("id"));
  const columns = Array.filter(possible, (column) => column !== false);
  const beside = Option.getOrElse(
    Array.findFirstIndex(columns, ({ isBeside = false }) => isBeside),
    () => columns.length - 1,
  );
  const blocks = group === undefined ? [{ id: "all", group, rows }] : blocksOf(rows, group);
  const headOf = (within: H, chosen: ReadonlyArray<string> | null, own: Group, members: ReadonlyArray<string>) => {
    const isWhole = chosen !== null && Array.every(members, (id) => Array.contains(chosen, id));
    return within.tr
      .key(own.id)
      .class("group", isWhole && "row-chosen")
      .children(
        chosen !== null &&
          within.td.class("tick").children(
            BareCheck(within, {
              label: several.choose(own.name),
              isChecked: isWhole,
              isPartly: !isWhole && Array.some(members, (id) => Array.contains(chosen, id)),
              onToggle: (isChecked) =>
                Message.Chose({ ids: isChecked ? Array.union(chosen, members) : Array.difference(chosen, members) }),
            }),
          ),
        within.th.attrs({ scope: "rowgroup", colspan: `${columns.length}` }).children(
          within.a.attr("href", own.href).children(own.name),
          ...Array.map(own.facts, (fact) => within.span.key(fact).class("group-fact").children(fact)),
          ...Array.map(own.leads ?? [], (lead) =>
            within.span
              .key(lead.name)
              .class("group-fact")
              .children(lead.name, " ", PartLink(within, words, { href: lead.href, label: lead.value, of: lead.name })),
          ),
        ),
        within.td.class("number", "cell-beside").children(own.sum),
      );
  };
  const draw: Draw = (within, chosen) =>
    within.table
      .class("list")
      .attr("aria-label", label)
      .children(
        // One column without anything to do needs nobody to say what it is.
        (chosen !== null || sorting !== undefined || next !== undefined || Array.isReadonlyArrayNonEmpty(columns)) &&
          within.thead(
            within.tr(
              chosen !== null &&
                within.td.class("tick").children(
                  BareCheck(within, {
                    label: chosen.length === choosable.length ? several.none : several.all,
                    isChecked: chosen.length === choosable.length,
                    isPartly: chosen.length > 0 && chosen.length < choosable.length,
                    onToggle: (isChecked) => Message.Chose({ ids: isChecked ? choosable : [] }),
                  }),
                ),
              Title(within, first, sorting),
              ...Array.map(columns, (column) => Title(within, column, sorting)),
              next !== undefined && within.td(),
            ),
          ),
        ...Array.map(blocks, (block) =>
          within.tbody.key(block.id).children(
            ...(block.group === undefined
              ? []
              : [headOf(within, chosen, block.group, Array.map(block.rows, Struct.get("id")))]),
            ...Array.map(block.rows, (row) => {
              const page = href(row);
              const isChosen = chosen !== null && Array.contains(chosen, row.id);
              const way = next?.(row) ?? null;
              return within.tr
                .key(row.id)
                .class(isChosen && "row-chosen", row.id === open && "row-open")
                .on("focusin", () => Message.Reached({ id: row.id }))
                .children(
                  chosen !== null &&
                    within.td.class("tick").children(
                      canChoose(row) &&
                        BareCheck(within, {
                          label: several.choose(name(row)),
                          isChecked: isChosen,
                          onToggle: (isChecked) =>
                            Message.Chose({
                              ids: isChecked ? [...chosen, row.id] : Array.filter(chosen, (id) => id !== row.id),
                            }),
                        }),
                    ),
                  within.th.attr("scope", "row").children(
                    page === null
                      ? Stated(within, title(row))
                      : (open === undefined ? within.a : staying(within.a, () => Message.Opened({ id: row.id })))
                          .ref(Row.at(row.id))
                          .attrs({ href: page, "aria-current": row.id === open ? "true" : undefined })
                          .children(
                            row.id === open
                              ? InSight(within, {
                                  key: row.id,
                                  props: {},
                                  view: (here) => here.name(within.span).children(Stated(within, title(row))),
                                })
                              : Stated(within, title(row)),
                          ),
                    ...(about?.(within, row) ?? []),
                  ),
                  ...Array.map(
                    columns,
                    ({ cell, isNumber = false, isSaid, isShort = false, name: column, room }, index) =>
                      within.td
                        .key(column)
                        .class(
                          isNumber && "number",
                          isShort && "short",
                          index === beside && "cell-beside",
                          isSaid?.(row) === true && "cell-said",
                        )
                        .style(ownLeast(room))
                        .attr("data-name", column)
                        .children(Stated(within, cell(within, row))),
                  ),
                  next !== undefined &&
                    within.td
                      .key("next")
                      .class("next")
                      .children(
                        way !== null &&
                          within.a
                            .attrs({ href: way.href, "aria-label": words.messages.common.about(way.label, name(row)) })
                            .children(way.label),
                      ),
                );
            }),
          ),
        ),
        Array.isReadonlyArrayNonEmpty(total) &&
          Totals(within, words, columns.length + (chosen === null ? 1 : 2), total, totalName),
      );
  // Several lists may stand on a page, each with a name of its own.
  return Rows(h, {
    key: label,
    props: {
      ids,
      choosable,
      columns: [
        { name: first.name },
        ...Array.map(columns, Struct.pick(["name", "isNumber", "room"])),
        ...(next === undefined ? [] : [{ name: null }]),
      ],
      draw,
      ...(open === undefined ? {} : { open }),
      ...(assign === undefined ? {} : { assign }),
    },
  });
};
