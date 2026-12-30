/** What the days of the calendar have: what each entry says, where it leads, and when on its day it is. */
import { Array, Number, Option, Order, String } from "effect";
import type { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import type { Wording } from "#components/Words";
import { CalendarEntry, CalendarKind, type DayEntries, type EventTime } from "#domain/Calendar";
import type { CalendarDate } from "#domain/CalendarDate";
import { atMinute, type ClockTime } from "#domain/ClockTime";
import { furthest } from "#domain/DailySchedule";
import type { DailySubject } from "#domain/DailyWork";
import type { CalendarEventId } from "#domain/Ids";
import { Waiting } from "#domain/Workbench";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { type Reader, serviceTitle } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { objectPage, subjectName } from "../logs/Scheduled.ts";
import { isLate, placeOf } from "../overview/Entries.ts";

export interface Reads {
  readonly words: Wording;
  readonly texts: StaffTexts;
  readonly visit: Reader;
}

/** An entry as it is told. */
export interface Told {
  readonly key: string;
  readonly kind: CalendarKind;
  readonly name: string;
  /** The same in fewer words, for a day of the month. */
  readonly brief: string;
  /** What is told beside its name where there is room. */
  readonly about: string;
  readonly href: string | null;
  /** When it begins, unless it takes the whole day or only has to be done by then. */
  readonly at: ClockTime | null;
  /** It should have been done. */
  readonly isLate: boolean;
}

/** The form for an event. */
type FormOf = (id: CalendarEventId) => string;

const plain = { about: "", at: null, isLate: false };

/** When something begins on a day. If it goes on from the day before, that is at midnight, or it takes the whole day. */
const beginsAt = ({ endsAt, endsOn, startsAt, startsOn }: EventTime, on: CalendarDate): ClockTime | null => {
  if (on === startsOn) return startsAt;
  return on === endsOn && endsAt !== null ? atMinute(0) : null;
};

/** An invoice and an order need nothing but the number, where it is said what is done with them. */
const briefly = (words: Wording, texts: StaffTexts, subject: DailySubject): string =>
  subject._tag === "Invoice"
    ? (subject.invoice.number ?? "")
    : subject._tag === "Order"
      ? subject.order.number
      : subjectName(words, texts, subject);

const said = (
  { texts, visit, words }: Reads,
  entry: CalendarEntry,
  on: CalendarDate,
  formOf: FormOf,
): Omit<Told, "brief" | "kind"> & { readonly brief?: string } => {
  const { format, messages, translate } = words;
  const { calendar: own } = texts.planning;
  const { common, vocabulary } = messages;
  return CalendarEntry.match(entry, {
    Event: ({ id, text, title, ...time }) => ({
      ...plain,
      key: id,
      name: title,
      about: Array.headNonEmpty(String.split("\n")(text)),
      href: formOf(id),
      at: beginsAt(time, on),
    }),
    Note: ({ id, title }) => ({
      ...plain,
      key: id,
      name: title,
      href: StaffRoute.Note.href({ params: { id } }),
    }),
    Work: ({ id, title, ...time }) => ({
      ...plain,
      key: id,
      name: translate(title),
      href: visit.sees("NetworkIssue") ? StaffRoute.NetworkIssue.href({ params: { id } }) : null,
      at: beginsAt(time, on),
    }),
    Due: (waiting) => {
      const { href, name } = placeOf({ texts, words }, waiting);
      return {
        ...plain,
        key: waiting.id,
        name: Waiting.isAnyOf(["Todo", "Invoices"])(waiting.what)
          ? name
          : common.about(vocabulary.queueKind[waiting.what._tag], name),
        href,
        isLate: waiting.due !== null && isLate(words, waiting.due),
      };
    },
    TaxReturn: ({ id, name, span }) => ({
      ...plain,
      key: id,
      name: common.about(vocabulary.queueKind.TaxReturn, name),
      about: format.span(span),
      href: visit.sees("TaxReturns") ? StaffRoute.TaxReturns.href({ search: { open: id, from: span.from } }) : null,
      isLate: on < words.today,
    }),
    Task: ({ at, count, runId, subject, task }) => ({
      ...plain,
      key: `${task} ${runId ?? "ahead"}`,
      ...(subject === null
        ? {
            name: own.times(format.number(count), vocabulary.scheduledTask[task]),
            brief: own.times(format.number(count), own.tasks[task]),
          }
        : {
            name: common.about(vocabulary.scheduledTask[task], subjectName(words, texts, subject)),
            brief: own.briefly(own.tasks[task], briefly(words, texts, subject)),
          }),
      href:
        (subject === null ? null : objectPage(visit, subject)) ??
        (runId === null
          ? StaffRoute.Automation.href({ search: { task, days: furthest } })
          : StaffRoute.DailyRun.href({ params: { id: runId }, search: { task } })),
      at,
    }),
    Service: ({ service }) => ({
      ...plain,
      key: service.id,
      name: own.renewal(serviceTitle(words, texts, service)),
      href: StaffRoute.Service.href({ params: { id: service.id } }),
    }),
    Domain: ({ id, isExpiry, name }) => ({
      ...plain,
      key: isExpiry ? `${id} expiry` : id,
      name: isExpiry ? own.expiry(format.host(name)) : own.renewal(format.host(name)),
      href: StaffRoute.Domain.href({ params: { id } }),
    }),
  });
};

/** An entry of a day as that day tells it. */
export const toldOf = (
  reads: Reads,
  kind: CalendarKind,
  entry: CalendarEntry,
  on: CalendarDate,
  formOf: FormOf,
): Told => {
  const told = said(reads, entry, on, formOf);
  return { brief: told.name, ...told, kind };
};

const byClock = Order.mapInput(Order.String, ({ at }: Told) => at ?? "");

/** What a day has: first what takes all of it, then what has to be done by its end, and then the rest by the clock. */
export const toldOn = (reads: Reads, all: ReadonlyArray<DayEntries>, on: CalendarDate, formOf: FormOf) =>
  Array.sort(
    Array.flatMap(CalendarKind.literals, (kind): ReadonlyArray<Told> => {
      const held = Array.findFirst(all, (one) => one.day === on && one.kind === kind);
      return Array.flatMap(Option.toArray(held), ({ entries }) =>
        Array.map(entries, (entry) => toldOf(reads, kind, entry, on, formOf)),
      );
    }),
    byClock,
  );

/** How much a day has. */
export const countOn = (all: ReadonlyArray<DayEntries>, on: CalendarDate): number =>
  Number.sumAll(Array.map(all, ({ count, day }) => (day === on ? count : 0)));

/** The way to what an entry is about, if there is one. */
const wayTo = <M>(h: Html.H<M>, told: Told) =>
  (told.href === null ? h.span : h.a.attr("href", told.href)).class(told.isLate && "late");

/**
 * An entry as a block in its day. A narrow one has no room for all that it says, so whoever points at it is told the rest.
 */
export const Block = <M>(
  h: Html.H<M>,
  { words }: Reads,
  told: Told,
  {
    hasAbout = false,
    hasTime,
    isBrief = false,
  }: { readonly hasTime: boolean; readonly hasAbout?: boolean; readonly isBrief?: boolean },
) => {
  const { about, at, brief, kind, name } = told;
  const timed = (text: string) => (hasTime && at !== null ? `${words.format.clock(at)} ${text}` : text);
  return wayTo(h, told)
    .class("calendar-entry", "cut")
    .attrs({ "data-kind": kind, title: timed(name) })
    .children(
      timed(isBrief ? brief : name),
      hasAbout && about !== "" && h.span.class("cut").attr("title", about).children(about),
    );
};

/** What one day has, one below the other. */
export const DayPart = <M>(
  h: Html.H<M>,
  reads: Reads,
  all: ReadonlyArray<DayEntries>,
  on: CalendarDate,
  formOf: FormOf,
) => {
  const { texts, words } = reads;
  const { calendar: own } = texts.planning;
  const told = toldOn(reads, all, on, formOf);
  const rest = countOn(all, on) - told.length;
  const beside = ({ at, kind }: Told) =>
    at === null
      ? { automatic: own.automatic, due: own.due, event: own.allDay, renewal: own.renewals }[kind]
      : words.format.clock(at);
  return Part(
    h,
    { title: words.format.dayAndWeekday(on) },
    Array.isReadonlyArrayEmpty(told)
      ? h.p.class("faint").children(own.nothing)
      : h.ul
          .class("agenda")
          .children(
            ...Array.map(told, (one) =>
              h.li
                .key(`${one.kind} ${one.key}`)
                .children(
                  h.span.class("agenda-at").children(beside(one)),
                  h.div.children(
                    wayTo(h, one).children(one.name),
                    one.about !== "" && h.div.class("faint small").children(one.about),
                  ),
                ),
            ),
          ),
    rest > 0 && h.p.class("faint small").children(own.more(words.format.count(rest))),
  );
};
