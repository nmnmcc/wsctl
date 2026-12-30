/** How the entries of the logs look, in the list of all and wherever a few of them stand. */
import { Array, type DateTime } from "effect";
import { UiHttpApi, type View } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { IconName } from "#components/Icon";
import { LineItem } from "#components/Lines";
import { Breaking, Recent, Said, Status } from "#components/Show";
import { Rows } from "#components/Table";
import type { Wording } from "#components/Words";
import { addDays } from "#domain/CalendarDate";
import { TimelineEntry } from "#domain/Logs";
import { mailStateOf } from "#domain/MailLog";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";
import { CustomerLink, type Reader } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { actorOf, entryName, outcomeOf } from "./EntryTexts.ts";
import { outcomeMoods } from "./IncomingParts.ts";
import { moods } from "./MailParts.ts";

/** What happened, from all logs or from one. */
export class ListTimeline extends UiHttpApi.QueryService<ListTimeline>()("staff/ListTimeline", {
  ...queries,
  group: "logs",
  endpoint: "timeline",
}) {}

/** How it ended. What somebody did says so itself, as it can be that they were turned away. */
export const EntryState = <M>(h: Html.H<M>, texts: StaffTexts, entry: TimelineEntry) => {
  const name = outcomeOf(texts, entry);
  if (name === null) return null;
  const mood = TimelineEntry.match(entry, {
    Activity: () => "quiet" as const,
    Mail: (mail) => moods[mailStateOf(mail)],
    Incoming: ({ outcome }) => outcomeMoods[outcome],
    Call: ({ failed }) => (failed ? ("bad" as const) : ("good" as const)),
    Failure: () => "bad" as const,
    Mistake: () => "bad" as const,
  });
  return Status(h, mood, name);
};

/** The page of an entry. One of a job that was given up says more, and there it is tried again. */
const entryPage = (entry: TimelineEntry): string =>
  entry._tag === "Failure"
    ? StaffRoute.Failure.href({ params: { id: entry.id } })
    : StaffRoute.LogEntry.href({ params: { id: entry.id } });

/** Some entries, each of which leads to all that it says. */
export const LogRows = <M>(
  h: Html.H<M>,
  reads: { readonly words: Wording; readonly texts: StaffTexts; readonly visit: Reader },
  entries: Array.NonEmptyReadonlyArray<TimelineEntry>,
) => {
  const { texts, visit, words } = reads;
  const { logs } = texts;
  const nameOf = entryName(reads);
  return Rows(h, words, {
    rows: entries,
    key: ({ id }) => id,
    columns: [
      { name: logs.entry, cell: (entry) => h.a.attr("href", entryPage(entry)).children(Said(h, nameOf(entry))) },
      { name: logs.kind, isShort: true, cell: ({ _tag }) => logs.kinds[_tag] },
      {
        name: texts.titles.Customer,
        cell: (entry) => (entry.customer === null ? null : CustomerLink(h, words, visit, entry.customer)),
      },
      { name: logs.by, cell: (entry) => Breaking(h, actorOf(reads, entry)) },
      { name: logs.calls.result, isShort: true, cell: (entry) => EntryState(h, texts, entry) },
      { name: logs.when, isNumber: true, isShort: true, cell: ({ createdAt }) => Recent(h, words, createdAt) },
    ],
  });
};

/** Entries of one day stand together, so that for each of them the time is enough. */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- The page sees through it what its lines need.
export const Days = <M, A extends { readonly createdAt: DateTime.Utc }, C extends View.Children<M>[number]>(
  h: Html.H<M>,
  { texts: { logs }, words: { format, openedAt } }: { readonly words: Wording; readonly texts: StaffTexts },
  entries: Array.NonEmptyReadonlyArray<A>,
  line: (entry: A) => C,
) => {
  const today = format.dayOf(openedAt);
  const yesterday = addDays(today, -1);
  return h.div.class("stack").children(
    ...Array.map(
      Array.groupWith(entries, (one, other) => format.dayOf(one.createdAt) === format.dayOf(other.createdAt)),
      (ofDay) => {
        const day = format.dayOf(ofDay[0].createdAt);
        const name = day === today ? logs.today : day === yesterday ? logs.yesterday : format.day(day);
        return h.section
          .key(day)
          .class("log-day")
          .children(
            h.h2(name),
            h.ul
              .class("lines")
              .attr("aria-label", name)
              .children(...Array.map(ofDay, line)),
          );
      },
    ),
  );
};

interface Entry {
  readonly id: string;
  readonly title: string;
  /** Who and what it was about. */
  readonly about: ReadonlyArray<string>;
  readonly createdAt: DateTime.Utc;
  readonly icon: IconName;
}

const lineOf = ({ format }: Wording, { about, createdAt, icon, id, title }: Entry) => ({
  key: id,
  name: title,
  about: Array.join(
    Array.filter(about, (part) => part !== ""),
    " · ",
  ),
  icon,
  end: format.time(createdAt),
});

/** An entry that says everything in its line, and may lead to what it was about. */
export const LogLine = <M>(h: Html.H<M>, words: Wording, { href, ...entry }: Entry & { readonly href?: string }) =>
  LineItem(h, { ...lineOf(words, entry), href });
