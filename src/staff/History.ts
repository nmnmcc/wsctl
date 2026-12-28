/** The latest that happened to a record, for a part of its page. Whoever may read the logs finds the rest there. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Log } from "#components/Log";
import { Part, PartLink } from "#components/Record";
import { Status } from "#components/Show";
import { type Wording, Words } from "#components/Words";
import { EventArea } from "#domain/Hooks";
import type { TimelineEntry, TimelineFilter } from "#domain/Logs";
import { RecordId, RelatedKind } from "#domain/Matter";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "./Client.ts";
import type { Reader } from "./Links.ts";
import { actorOf, entryName } from "./pages/logs/EntryTexts.ts";
import { ListTimeline } from "./pages/logs/LogParts.ts";
import { StaffRoute } from "./routes.ts";
import { Texts } from "./Texts.ts";
import { Visit } from "./Visit.ts";

class GetHistory extends UiHttpApi.QueryService<GetHistory>()("staff/GetHistory", {
  ...queries,
  group: "overview",
  endpoint: "history",
}) {}

/** So many entries are enough to know what was done last. */
const most = 5;

interface Reads {
  readonly words: Wording;
  readonly texts: StaffTexts;
  readonly visit: Reader;
}

/** What the part is called, with the way to all of it for whoever may read the logs. */
const headOf = <M>(h: Html.H<M>, { texts, visit, words }: Reads, search: TimelineFilter) => ({
  title: texts.logs.views.Activity,
  more:
    visit.sees("Log") &&
    PartLink(h, words, {
      href: StaffRoute.Log.href({ search }),
      label: words.messages.common.all,
      of: texts.logs.views.Activity,
    }),
});

const Latest = <M>(h: Html.H<M>, reads: Reads, entries: ReadonlyArray<TimelineEntry>) => {
  const { common, vocabulary } = reads.words.messages;
  const what = entryName(reads);
  return Array.isReadonlyArrayNonEmpty(entries)
    ? Log(
        h,
        Array.map(Array.take(entries, most), (entry) => ({
          key: entry.id,
          when: reads.words.format.instant(entry.createdAt),
          // Of a mail it is of more use to know who has it. One that went to several people is there for each.
          who: entry._tag === "Mail" ? reads.texts.logs.mailTo(entry.recipient) : actorOf(reads, entry),
          what: h.span
            .class("row")
            .children(entry._tag === "Failure" && Status(h, "bad", vocabulary.queueKind.Failure), what(entry)),
        })),
      )
    : h.p.class("faint").children(common.nothing);
};

export const History = Html.component({
  name: "History",
  props: Schema.Struct({ kind: RelatedKind, id: RecordId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    history: { query: GetHistory, args: ({ props }) => ({ params: props, query: { only: "deeds" as const } }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      Part(
        h,
        headOf(h, h.reads, { about: h.props.id }),
        Loaded(h, h.reads.words, h.queries.history, ({ entries }) => Latest(h, h.reads, entries)),
      ),
  })
  .pipe(Component.provide(GetHistory.layer));

/** What was done to something that staff have set up, for those who may read the logs. */
export const RecordLog = Html.component({
  name: "RecordLog",
  props: Schema.Struct({ id: RecordId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    entries: {
      query: ListTimeline,
      args: ({ props: { id } }) => ({ query: { kind: "Activity" as const, about: id } }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      Part(
        h,
        headOf(h, h.reads, { about: h.props.id }),
        Loaded(h, h.reads.words, h.queries.entries, ({ entries }) => Latest(h, h.reads, entries)),
      ),
  })
  .pipe(Component.provide(ListTimeline.layer));

/** What was done in one of the areas of wsctl lately, whatever it was about, for those who may read the logs. */
export const AreaLog = Html.component({
  name: "AreaLog",
  props: Schema.Struct({ area: EventArea }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    entries: {
      query: ListTimeline,
      args: ({ props: { area } }) => ({ query: { kind: "Activity" as const, area } }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      Part(
        h,
        headOf(h, h.reads, { kind: "Activity", area: h.props.area }),
        Loaded(h, h.reads.words, h.queries.entries, ({ entries }) => Latest(h, h.reads, entries)),
      ),
  })
  .pipe(Component.provide(ListTimeline.layer));
