/** The keys of programs that use the API, as those see them who have made them, and staff whoever has one. */
import { Array, DateTime, Duration, Number, Option, type Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { NotFound } from "#domain/Errors";
import type { ApiKeyId } from "#domain/Ids";
import { type AnyKey, type CustomerKeyView, KeyFilter, type keyInput, keyStateAt } from "#domain/Keys";
import { writtenAs } from "#domain/Network";

import { Columns } from "./Chart.ts";
import { permissionsText } from "./Contact.ts";
import type { Fields } from "./Fields.ts";
import type * as Form from "./Form.ts";
import { type Content, Detail, Figures, Part } from "./Record.ts";
import { Day, Facts, Moment, Recent, Status } from "./Show.ts";
import { Table } from "./Table.ts";
import { Choices } from "./Views.ts";
import type { Wording } from "./Words.ts";

/** One of the keys, or that there is none like it. */
export const keyIn = <K extends AnyKey, E>(
  keys: AsyncResult.AsyncResult<ReadonlyArray<K>, E>,
  id: ApiKeyId,
): AsyncResult.AsyncResult<K, E | NotFound> =>
  AsyncResult.flatMap(keys, (all) =>
    Option.match(
      Array.findFirst(all, (one) => one.id === id),
      { onNone: () => AsyncResult.fail(new NotFound()), onSome: (key) => AsyncResult.success(key) },
    ),
  );

/** How it stands with a key. What was replaced is to end, so nobody has to be warned of that. */
export const KeyState = <M>(
  h: Html.H<M>,
  { messages: { keys: own }, openedAt }: Wording,
  { expiresAt, isReplaced, isResting }: Pick<AnyKey, "expiresAt" | "isReplaced" | "isResting">,
) => {
  const state = keyStateAt(openedAt, expiresAt);
  if (state === "expired") return Status(h, "bad", own.ended);
  if (isResting) return Status(h, "quiet", own.resting);
  if (isReplaced) return Status(h, "quiet", own.replaced);
  return state === "expiring" ? Status(h, "warn", own.ending) : Status(h, "good", own.valid);
};

/** What a program may do in the account of a customer, in a few words for a list. */
export const keyRights =
  <M>(h: Html.H<M>, words: Wording) =>
  ({ mayChange, permissions }: CustomerKeyView) => {
    const { keys: own } = words.messages;
    return h.div(
      permissionsText(words, permissions),
      h.div.class("faint small").children(mayChange ? own.mayChange : own.readOnly),
    );
  };

/** The end of a key by which whoever has it finds it. */
export const endingOf = ({ ending }: Pick<AnyKey, "ending">): string => `…${ending}`;

const networksOf = ({ format, messages: { keys: own } }: Wording, { networks }: AnyKey): string =>
  Array.isReadonlyArrayEmpty(networks) ? own.anywhere : format.list(Array.map(networks, writtenAs));

const callsOf = ({ days }: AnyKey): number => Number.sumAll(Array.map(days, Struct.get("calls")));

const month = Duration.days(30);

const matches = (now: DateTime.Utc, filter: KeyFilter, { createdAt, expiresAt, lastUse }: AnyKey): boolean =>
  filter === "unused"
    ? DateTime.isLessThan(lastUse?.at ?? createdAt, DateTime.subtractDuration(now, month))
    : expiresAt !== null && DateTime.between(expiresAt, { minimum: now, maximum: DateTime.addDuration(now, month) });

/** Whose a key is, where they belong to different people, and what it may do. The two sides have other words for both. */
interface Told<K, C> {
  readonly owner: { readonly label: string; readonly of: (key: K) => string } | null;
  readonly permissions: (key: K) => C;
}

/** The keys, with the ways to those that need a look. */
export const KeyList = <M, K extends AnyKey, C extends Content<M>>(
  h: Html.H<M>,
  words: Wording,
  keys: ReadonlyArray<K>,
  {
    filter,
    hrefOf,
    label,
    listed,
    owner,
    permissions,
  }: Told<K, C> & {
    /** What all of them are called. */
    readonly label: string;
    readonly filter: KeyFilter | undefined;
    /** The page of one. */
    readonly hrefOf: (id: ApiKeyId) => string;
    /** The page with those of them. */
    readonly listed: (filter: KeyFilter | undefined) => string;
  },
) => {
  const {
    format,
    messages: { common, keys: own },
  } = words;
  const those = (one: KeyFilter | undefined) =>
    one === undefined ? keys : Array.filter(keys, (key) => matches(words.openedAt, one, key));
  const names = { ending: own.endingSoon, unused: own.unused };
  return h.div.class("stack").children(
    keys.length > 1 &&
      Choices(
        h,
        label,
        Array.map([undefined, ...KeyFilter.literals], (one) => ({
          label: one === undefined ? own.all : names[one],
          count: format.number(those(one).length),
          href: listed(one),
          isCurrent: one === filter,
        })),
      ),
    Table(h, words, {
      rows: those(filter),
      key: ({ id }) => id,
      empty: { text: filter === undefined ? own.none : common.notFound, add: null },
      columns: [
        {
          name: own.description,
          cell: (key) =>
            h.div(
              h.a.attr("href", hrefOf(key.id)).children(key.description),
              h.div.class("faint small").children(h.code(endingOf(key))),
            ),
        },
        ...(owner === null ? [] : [{ name: owner.label, cell: (key: K) => owner.of(key) }]),
        { name: own.permissions, cell: permissions },
        // Beside whose they are there is no room for these as well. The page of the key has them.
        ...(owner === null ? [{ name: own.networks, cell: (key: K) => networksOf(words, key) }] : []),
        {
          name: own.lastUsedAt,
          cell: ({ lastUse }: K) => (lastUse === null ? own.never : Recent(h, words, lastUse.at)),
        },
        { name: own.callsFor, isNumber: true, room: 4, cell: (key: K) => format.number(callsOf(key)) },
        {
          name: own.expiresAt,
          isShort: true,
          cell: ({ expiresAt, isReplaced, isResting }: K) =>
            h.div(
              expiresAt === null ? own.endless : Day(h, words, format.dayOf(expiresAt)),
              (isReplaced || isResting || keyStateAt(words.openedAt, expiresAt) !== "valid") &&
                h.div(KeyState(h, words, { expiresAt, isReplaced, isResting })),
            ),
        },
      ],
    }),
  );
};

/** A key: what it may do and from where, and what programs did with it. */
export const KeyRecord = <
  M,
  K extends AnyKey,
  C extends Content<M>,
  Title extends Content<M>,
  const Actions extends View.Children<M>,
>(
  h: Html.H<M>,
  words: Wording,
  key: K,
  {
    access = null,
    actions,
    owner,
    permissions,
    title,
  }: Told<K, C> & {
    readonly title: Title;
    /** Whether the program only reads, if its key says that besides its permissions. */
    readonly access?: string | null;
    readonly actions: Actions;
  },
) => {
  const {
    format,
    messages: { keys: own },
  } = words;
  const { createdAt, days, expiresAt, lastUse } = key;
  const today = Array.lastNonEmpty(days);
  const sums = Array.reduce(days, { calls: 0, took: 0 }, (sum, { calls, took }) => ({
    calls: sum.calls + calls,
    took: sum.took + took,
  }));
  return Detail(
    h,
    {
      title,
      state: KeyState(h, words, key),
      about: h.code(endingOf(key)),
      actions,
      figures: Figures(h, [
        [owner?.label ?? "", owner?.of(key) ?? null],
        [own.access, access],
        [own.networks, networksOf(words, key)],
        [own.createdAt, Day(h, words, format.dayOf(createdAt))],
        [own.expiresAt, expiresAt === null ? own.endless : Moment(h, words, expiresAt)],
      ]),
      aside: [
        Part(
          h,
          { title: own.lastCall },
          lastUse === null
            ? h.p.class("faint").children(own.never)
            : Facts(h, [
                [own.time, Moment(h, words, lastUse.at)],
                [own.from, h.code(lastUse.from)],
                [own.result, UseStatus(h, lastUse.status)],
              ]),
        ),
      ],
    },
    Part(
      h,
      { title: own.callsFor },
      Figures(h, [
        [own.today, format.number(today.calls)],
        [own.refused, format.number(Number.sumAll(Array.map(days, Struct.get("refused"))))],
        [own.took, sums.calls === 0 ? "–" : format.duration(Duration.millis(Math.round(sums.took / sums.calls)))],
      ]),
      Columns(
        h,
        words,
        own.calls,
        Array.map(days, ({ calls, day }) => ({
          label: format.day(day),
          value: calls,
          written: format.number(calls),
          isHot: day === today.day,
        })),
      ),
    ),
    Part(h, { title: own.permissions }, permissions(key)),
  );
};

/** With which status of HTTP a call was answered. */
export const UseStatus = <M>(h: Html.H<M>, status: number) => Status(h, status < 400 ? "good" : "bad", `${status}`);

/** For how long a key can be made, by the texts that stand for it in the markup. */
const lifetimes = { "30": 30, "90": 90, "365": 365, null: null } as const;

type Asked = Schema.Struct<typeof keyInput>["Encoded"];

/** What is asked about every key that is made. A key that nobody thinks of any more ends by itself, unless its maker wants something else. */
export const blankKey = { description: "", networks: [], days: 90 } as const satisfies Asked;

/** What every key is asked for besides what it may do. */
export const KeyFields = <M, Whole extends object>(
  h: Html.H<M>,
  { messages: { keys: own } }: Wording,
  fields: Fields<M, Whole>,
  { days, description, networks }: { readonly [Name in keyof Asked]: Form.Cell<Asked[Name], Whole> },
) =>
  h.div.class("columns columns-l").children(
    h.div.class("stack").children(
      fields.text(description, { label: own.description }),
      fields.select(
        { ...days, value: `${days.value}`, set: (chosen) => days.set(lifetimes[chosen]) },
        {
          label: own.days,
          options: Array.map(Struct.keys(lifetimes), (value) => ({
            value,
            label: value === "null" ? own.endless : own.forDays(value),
          })),
        },
      ),
    ),
    fields.lines(networks, { label: own.networks, hint: own.networksHint }),
  );

/** Where the calls are described that a key can make: for people, and for programs that make clients of it. */
export const Manuals = <M>(
  h: Html.H<M>,
  { messages: { keys: own } }: Wording,
  { openapi, reference }: { readonly reference: string | null; readonly openapi: string },
) =>
  h.p
    .class("row")
    .children(
      reference !== null && h.a.attrs({ href: reference, rel: "external" }).children(own.manual),
      h.a.attrs({ href: openapi, rel: "external" }).children(own.openapi),
    );
