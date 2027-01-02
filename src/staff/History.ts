/** The latest that happened to a record, for a part of its page. Whoever may read the logs finds the rest there. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Log } from "#components/Log";
import { Part, PartLink } from "#components/Record";
import { Stated, Status } from "#components/Show";
import { type Wording, Words } from "#components/Words";
import { EventArea } from "#domain/Hooks";
import { CustomerId } from "#domain/Ids";
import type { TimelineEntry, TimelineFilter } from "#domain/Logs";
import { mailStateOf } from "#domain/MailLog";
import { RecordId, RelatedKind } from "#domain/Matter";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "./Client.ts";
import type { Reader } from "./Links.ts";
import { actorOf, entryName } from "./pages/logs/EntryTexts.ts";
import { ListTimeline } from "./pages/logs/LogParts.ts";
import { StaffRoute } from "./routes.ts";
import { Texts } from "./Texts.ts";
import { Visit } from "./Visit.ts";

/** What happened to a record, as far as whoever asks may see it. */
export class GetHistory extends UiHttpApi.QueryService<GetHistory>()("staff/GetHistory", {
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

/** What the part is called, with the way to all of it for whoever may read it. */
const headOf = <M>(
  h: Html.H<M>,
  { texts, visit, words }: Reads,
  all: Pick<StaffRoute, "_tag"> & { readonly href: string },
) => ({
  title: texts.logs.views.Activity,
  more:
    visit.sees(all._tag) &&
    PartLink(h, words, {
      href: all.href,
      label: words.messages.common.seeAll,
      of: texts.logs.views.Activity,
    }),
});

/** Whether two entries are one mail that went to several people, and it went out to both or to neither. */
const isSameMail = (one: TimelineEntry, other: TimelineEntry): boolean =>
  one._tag === "Mail" &&
  other._tag === "Mail" &&
  one.mailId === other.mailId &&
  mailStateOf(one) === mailStateOf(other);

const Latest = <M>(h: Html.H<M>, reads: Reads, entries: ReadonlyArray<TimelineEntry>) => {
  const { common, vocabulary } = reads.words.messages;
  const { logs } = reads.texts;
  const what = entryName(reads);
  /** Of a mail it is of more use to know who has it than who has sent it. */
  const receiversOf = (mail: typeof TimelineEntry.cases.Mail.Type) => {
    const all = Array.countBy(entries, (entry) => isSameMail(mail, entry));
    return all === 1 ? logs.mailTo(mail.recipient) : logs.mailToSeveral(reads.words.format.count(all));
  };
  return Array.isReadonlyArrayNonEmpty(entries)
    ? Log(
        h,
        Array.map(Array.take(Array.dedupeWith(entries, isSameMail), most), (entry) => ({
          key: entry.id,
          when: reads.words.format.instant(entry.createdAt),
          who: entry._tag === "Mail" ? receiversOf(entry) : actorOf(reads, entry),
          what: h.span
            .class("row")
            .children(
              entry._tag === "Failure" && Status(h, "bad", vocabulary.queueKind.Failure),
              Stated(h, what(entry)),
            ),
        })),
      )
    : h.p.class("faint").children(common.nothing);
};

const inLog = (search: TimelineFilter) => ({ _tag: "Log", href: StaffRoute.Log.href({ search }) }) as const;

/** A customer has the whole history among their records. Of anything else it is in the logs. */
const allOf = ({ id, kind }: { readonly id: RecordId; readonly kind: RelatedKind }) =>
  kind === "Customer"
    ? ({
        _tag: "CustomerHistory",
        href: StaffRoute.CustomerHistory.href({ params: { id: CustomerId.make(id) } }),
      } as const)
    : inLog({ about: id });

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
        headOf(h, h.reads, allOf(h.props)),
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
        headOf(h, h.reads, inLog({ about: h.props.id })),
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
        headOf(h, h.reads, inLog({ kind: "Activity", area: h.props.area })),
        Loaded(h, h.reads.words, h.queries.entries, ({ entries }) => Latest(h, h.reads, entries)),
      ),
  })
  .pipe(Component.provide(ListTimeline.layer));
