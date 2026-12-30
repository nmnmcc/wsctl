/** When somebody is there to answer, on the clocks of whoever asks, if the operator tells. */
import { Array, DateTime, Duration, Equal, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { Facts, Status } from "#components/Show";
import { Words } from "#components/Words";
import { addDays, type CalendarDate, ofInstant, weekday } from "#domain/CalendarDate";
import { clockOf, type ClockTime, momentAt } from "#domain/ClockTime";
import type { Span } from "#domain/Spans";
import {
  after,
  always,
  daysOfWeek,
  type RestDay,
  type Shift,
  shiftOn,
  someSunday,
  type WorkTime,
} from "#domain/WorkTime";
import { clocksOf, orUtc } from "#domain/Zones";
import { timeZone as zoneName } from "#localization/Names";

import { queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class ReadHours extends UiHttpApi.QueryService<ReadHours>()("customer/ReadHours", {
  ...queries,
  group: "guestTickets",
  endpoint: "hours",
}) {}

/** The hours of one day, on the clocks of whoever reads them. */
export interface Told {
  /** The day on which they begin, or on which there are none. */
  readonly on: CalendarDate;
  /** From when until when. Until an earlier time they go on into the next day. */
  readonly shift: Shift | null;
  readonly isWhole: boolean;
}

/** The hours of a day as somebody elsewhere has them, for whom they may begin on the day before. */
const toldOn =
  ({ timeZone }: Pick<WorkTime, "timeZone">, zone: DateTime.TimeZone) =>
  (day: CalendarDate, shift: Shift): Told => {
    const there = (clock: ClockTime) => DateTime.setZone(momentAt(day, clock, timeZone), zone);
    const from = there(shift.from);
    return {
      on: ofInstant(from),
      shift: { from: clockOf(from), until: clockOf(there(shift.until)) },
      isWhole: shift.from === shift.until,
    };
  };

/** A day that is called like the first one of a week. */
const someMonday = addDays(someSunday, 1);

const daysFrom = (first: CalendarDate) => Array.makeBy(daysOfWeek.length, (index) => addDays(first, index));

/** The days of a week on which somebody works, with those that follow each other and are alike in one. */
export const spansOf = (
  { timeZone, week }: Pick<WorkTime, "timeZone" | "week">,
  zone: DateTime.TimeZone,
  today: CalendarDate,
): ReadonlyArray<{ readonly span: Span; readonly told: Told }> => {
  const told = Array.flatMap(daysFrom(today), (day) =>
    Array.map(Array.fromNullishOr(shiftOn({ week, restDays: [] }, day)), (shift) =>
      toldOn({ timeZone }, zone)(day, shift),
    ),
  );
  const named = Array.map(daysFrom(someMonday), (on) => ({
    on,
    told: Array.findFirst(told, (one) => weekday(one.on) === weekday(on)),
  }));
  const shiftIn = (found: Option.Option<Told>) => Option.map(found, ({ shift }) => shift);
  return Array.flatMap(
    Array.groupWith(named, (one, other) => Equal.equals(shiftIn(one.told), shiftIn(other.told))),
    (alike) => {
      const { on: from, told: found } = Array.headNonEmpty(alike);
      return Array.map(Option.toArray(found), (one) => ({
        span: { from, until: Array.lastNonEmpty(alike).on },
        told: one,
      }));
    },
  );
};

/** What is different on a day. Where nobody works, that counts from when somebody else would. */
export const restOf = (
  time: Pick<WorkTime, "timeZone" | "week">,
  zone: DateTime.TimeZone,
  { day, shift }: Pick<RestDay, "day" | "shift">,
): Told => {
  const usual = shiftOn({ week: time.week, restDays: [] }, day);
  if (shift !== null) return toldOn(time, zone)(day, shift);
  return { on: usual === null ? day : toldOn(time, zone)(day, usual).on, shift: null, isWhole: false };
};

export const Hours = Html.component({
  name: "Hours",
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { hours: { query: ReadHours, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format } = words;
      const own = texts.content.help.hours;
      const hours = Option.getOrNull(Option.flatMapNullishOr(AsyncResult.value(h.queries.hours), (found) => found));
      if (hours === null) return h.span.attr("hidden", "");
      const { openedAt } = words;
      const time = { ...hours, timeZone: orUtc(clocksOf(hours.timeZone)) };
      // Around the clock is the same everywhere.
      const zone = Equal.equals(hours.week, always) ? time.timeZone : format.here(openedAt).zone;
      const opens = after(time, openedAt, Duration.zero);
      const said = ({ isWhole, shift }: Told): string => {
        if (shift === null) return own.closed;
        // Somewhere else a whole day is parts of two.
        return isWhole && shift.from === "00:00"
          ? own.always
          : `${format.clock(shift.from)} – ${format.clock(shift.until)}`;
      };
      return Part(
        h,
        { title: own.title },
        Option.isSome(opens) &&
          h.div(
            Equal.equals(opens.value, openedAt)
              ? Status(h, "good", own.open)
              : Status(h, "quiet", own.opens(format.instant(opens.value))),
          ),
        Facts(h, [
          ...Array.map(
            spansOf(time, zone, words.today),
            ({ span, told }) => [format.weekdays(span), said(told)] as const,
          ),
          ...Array.map(hours.restDays, (rest) => {
            const told = restOf(time, zone, rest);
            return [
              format.day(told.on),
              h.span.children(said(told), " ", h.span.class("faint").children(words.translate(rest.name))),
            ] as const;
          }),
          [own.timeZone, zoneName(format, DateTime.zoneToString(zone), openedAt)] as const,
        ]),
      );
    },
  })
  .pipe(Component.provide(ReadHours.layer));
