/**
 * Where staff answer a ticket, or leave a note for each other. What stands there is saved while they write. An answer
 * waits for a moment before it goes out, and then there are only the ways to begin the next one.
 */
import { Array, DateTime, Equal, Option, Order, pipe, Schema, String, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { Button } from "#components/Button";
import { Segments } from "#components/Control";
import * as Fields from "#components/Fields";
import { Enclosures, Files, packing } from "#components/Files";
import * as Form from "#components/Form";
import { Breaking } from "#components/Show";
import { Outcome, Submit } from "#components/Submission";
import { told } from "#components/Toasts";
import { Holding } from "#components/Unsaved";
import { Words, type Wording } from "#components/Words";
import { quotesIn } from "#components/Writing";
import {
  above,
  allOf,
  blankDraft,
  DraftInput,
  Drafts,
  DraftState,
  type DraftView,
  isBlank,
  Sending,
  without,
} from "#domain/Drafts";
import { ActivityId, AdminId, CannedReplyId, DepartmentId, TicketId } from "#domain/Ids";
import { endonyms } from "#domain/Language";
import { CannedFile, StaffReplyInput, StaffTicketView } from "#domain/Support";
import { TicketStatusId } from "#domain/TicketStatus";
import { statusName } from "#localization/Statuses";

import * as Answering from "../../Answering.ts";
import { commands } from "../../Client.ts";
import { ticketKeys } from "../../Navigation.ts";
import { Give } from "../../Offline.ts";
import { Deed, type Upshot } from "../../Outbox.ts";
import { StaffRoute } from "../../routes.ts";
import * as Sheets from "../../Sheets.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { colleaguesIn, latestOf, ListColleagues, ListStatuses, readersOf, statusesIn, thoseAt } from "./Desk.ts";
import { chosen, ReadyTexts } from "./ReadyTexts.ts";

const pack = packing(StaffReplyInput);
const reply = {
  ...commands,
  group: "staffTickets",
  args: { params: Schema.Struct({ id: TicketId }), input: StaffReplyInput, files: Files },
  request: ({
    files,
    input,
    params,
  }: {
    readonly files: ReadonlyArray<File>;
    readonly input: StaffReplyInput;
    readonly params: { readonly id: TicketId };
  }) => ({ params, payload: pack(input, files) }),
} as const;

class AddTicketNote extends UiHttpApi.CommandService<AddTicketNote>()("staff/AddTicketNote", {
  ...reply,
  endpoint: "answer",
}) {}
class SendAnswer extends UiHttpApi.CommandService<SendAnswer>()("staff/SendAnswer", {
  ...reply,
  endpoint: "answerSoon",
}) {}

/**
 * A note stands in the ticket at once. An answer can be taken back for a moment. Both can wait until the server is there,
 * unless files come with them, for which a browser has no place.
 */
const Say: Form.Sender<
  {
    readonly params: { readonly id: TicketId };
    readonly number: string;
    readonly input: StaffReplyInput;
    readonly files: ReadonlyArray<File>;
  },
  Upshot | Sending | void,
  AddTicketNote | Give | SendAnswer
> = {
  success: Schema.Union([Give.success, SendAnswer.success, AddTicketNote.success]),
  make: ({ number, ...args }) =>
    Array.isReadonlyArrayEmpty(args.files)
      ? Give.make({ deed: Deed.cases.Reply.make({ ticketId: args.params.id, number, input: args.input }) })
      : args.input.internal === true
        ? AddTicketNote.make(args)
        : SendAnswer.make(args),
};

/** The answer that goes out in a moment, if it is one. */
const soonOf = (result: Upshot | Sending | void): Sending | null =>
  result === undefined ? null : !("_tag" in result) ? result : result._tag === "Soon" ? result.sending : null;

const isKept = (result: Upshot | Sending | void): boolean =>
  result !== undefined && "_tag" in result && result._tag === "Kept";

const Latest = Schema.NullOr(ActivityId);

/** Stands for no one among those who can take care of a ticket. */
const Nobody = Schema.Literal("nobody");

const AnswerForm = Form.about(
  "AnswerForm",
  Schema.Struct({
    id: TicketId,
    number: Schema.String,
    seen: Latest,
    /** The drafts of which the text consists. */
    takesIn: Schema.Array(DraftState),
    /** What of the text is lost with a step: the server may have it already, or the window, or neither. */
    loses: Holding,
  }),
  {
    input: Schema.Struct({
      message: StaffReplyInput.fields.message,
      internal: Schema.Boolean,
      note: DraftInput.fields.note,
      /** The canned replies that were put in. */
      canned: Schema.Array(CannedReplyId),
      cannedFiles: Schema.Array(CannedFile),
      /** Nothing leaves it to the server what becomes of the ticket. */
      status: Schema.NullOr(TicketStatusId),
      assignee: Schema.NullOr(Schema.Union([Nobody, AdminId])),
      enclosures: Enclosures,
    }),
    command: Say,
    args: (
      { assignee, canned, cannedFiles, enclosures, internal, message, note, status },
      { id, number, seen, takesIn },
    ) => ({
      params: { id },
      number,
      input: {
        message,
        internal,
        ...(note === "" ? {} : { note }),
        ...(Array.isReadonlyArrayEmpty(canned) ? {} : { canned }),
        ...(Array.isReadonlyArrayEmpty(cannedFiles) ? {} : { cannedFiles: Array.map(cannedFiles, Struct.get("id")) }),
        ...(Array.isReadonlyArrayEmpty(takesIn) ? {} : { takesIn }),
        // What others have done meanwhile does not make a note wrong.
        ...(internal
          ? {}
          : {
              seen,
              ...(status === null ? {} : { status }),
              ...(assignee === null ? {} : { assigneeId: assignee === "nobody" ? null : assignee }),
            }),
      },
      files: enclosures.files,
    }),
    loses: ({ cannedFiles, enclosures }, { loses }) =>
      Array.isReadonlyArrayEmpty(enclosures.files) && Array.isReadonlyArrayEmpty(cannedFiles) ? loses : "page",
    // After a note the next message is a note again, so that nothing goes to the other side that was not meant for it.
    forget: (values) => ({
      ...values,
      message: "",
      note: "",
      canned: [],
      cannedFiles: [],
      status: null,
      assignee: null,
      enclosures: { ...values.enclosures, files: [] },
    }),
  },
);

/** A draft that was written before, or somewhere else. */
const Earlier = Schema.Struct({ ...DraftState.fields, ...DraftInput.fields });
type Earlier = typeof Earlier.Type;

/** What comes into the form while it is open. */
const Arrival = Schema.Struct({
  /** What is new. */
  added: Schema.Array(Earlier),
  /** All that the form then consists of, if nobody has changed anything in it yet. */
  whole: Schema.Array(Earlier),
  isBelow: Schema.Boolean,
});

/** A draft without all else that is known of it. */
const earlier = ({ id, internal, message, note, number }: Earlier): Earlier => ({
  id,
  number,
  message,
  internal,
  note,
});
const byChange = Order.mapInput(DateTime.Order, ({ changedAt }: DraftView) => changedAt);

/** What the message is with a text that was ready, and the number that tells one such change from the next. */
const Extended = Schema.Struct({ ...chosen, number: Schema.Int });

/** What one does with what stands there. */
const deeds = {
  Sent: {
    result: Schema.NullOr(Sending),
    /** Whether it waits on this device, which is told already. */
    isKept: Schema.Boolean,
    wasNote: Schema.Boolean,
    /** What was written while it was on its way. */
    rest: DraftInput,
    /** The drafts of which it consists. */
    takesIn: Schema.Array(DraftState),
  },
  Began: { internal: Schema.Boolean },
  Discarded: {},
};
const Done = UiSchema.TaggedEnum({ ...deeds, Chose: chosen });
const Message = UiSchema.TaggedEnum({
  ...deeds,
  Wrote: { draft: DraftInput },
  /** What came from elsewhere stands in the form. */
  Took: { draft: DraftInput, gathered: Schema.Array(Earlier) },
  /** An answer was refused, as somebody else was faster. */
  WasOvertaken: {},
  /** Something has happened to the ticket, or drafts have come from elsewhere. */
  Refreshed: { arrived: Schema.Array(Earlier) },
});
const Events = UiSchema.TaggedEnum({
  Written: { isNote: Schema.Boolean },
  /** Somebody else has done something since the answer was begun. */
  Overtaken: { seen: Latest },
  Discarded: {},
});

const Paper = Schema.Struct({
  isOpen: Schema.Boolean,
  /** What the form began with, and how many there were before it. */
  begun: DraftInput,
  count: Schema.Int,
  isBlank: Schema.Boolean,
  /** Whether it is a note for colleagues by now. */
  isNote: Schema.Boolean,
  /** The last thing of the ticket that they knew of when they began to write. */
  seen: Latest,
  /** The drafts that were not written in this form and whose text stands there. */
  gathered: Schema.Array(Earlier),
  /** What the form is to take in. */
  arrival: Schema.NullOr(Arrival),
});

const Desk = Component.sharedKey({
  name: "Composer",
  schema: Paper,
  message: Message,
  receives: ["Wrote", "Took", "WasOvertaken", "Sent", "Began", "Discarded"],
});

const props = Schema.Struct({
  /** The ticket of the address. What is written on the page belongs to that, whatever it is a part of by then. */
  page: TicketId,
  ticket: StaffTicketView,
  departmentId: DepartmentId,
  /** What the server has of theirs. */
  drafts: Drafts.fields.own,
  /** What has come back last, to whichever ticket. */
  returned: Schema.NullOr(Answering.Returned),
  /** Whether it stands beside what others have written meanwhile. */
  isBehind: Schema.Boolean,
});
const composed = Schema.Struct({
  ...props.fields,
  /** What this window and this device have of the texts. */
  written: Sheets.Written,
});

const ofSheet = ({ draft, id, number }: Sheets.Kept): Earlier => ({ id, number, ...draft });

/** What else this device has of the ticket, and of those that are a part of it. */
const elsewhereOn = (written: Sheets.Written, { former, id }: StaffTicketView) =>
  Sheets.writtenBefore(written, [id, ...Array.map(former, Struct.get("id"))]);

/** What has come of the ticket from elsewhere since it was opened. */
const arrivedIn = ({ returned, ticket, written }: typeof composed.Type): ReadonlyArray<Earlier> => [
  ...Array.map(elsewhereOn(written, ticket), ofSheet),
  ...(returned?.ticketId === ticket.id ? Array.map(returned.drafts, earlier) : []),
];

/** Knows what is written in a ticket, from the first word until it is sent and comes back. */
const Composition = Html.component({
  name: "Composer",
  props: composed,
  model: Paper,
  message: Message,
  events: Events,
  shares: {
    key: Desk,
    value: ({ model }) => model,
    schema: Paper,
    receives: ["Wrote", "Took", "WasOvertaken", "Sent", "Began", "Discarded"],
  },
  reads: { words: Words },
  // Whoever comes back finds the form as they have left it. What they have written there is a draft from before then.
  restore: (model, { page, written }) => {
    const own = Sheets.writtenHere(written, page);
    return own === undefined ? model : { ...model, gathered: [ofSheet(own)] };
  },
}).make({
  init: ({ props: { drafts, ticket, written } }) => {
    // The server was asked just now, so it knows best of all that it has.
    const only = Array.filter(elsewhereOn(written, ticket), Sheets.isUnsaved);
    const gathered = without(
      [...Array.map(drafts, earlier), ...Array.map(only, ofSheet)],
      Array.flatMap(only, ({ takesIn }) => takesIn),
    );
    const begun = allOf(gathered);
    return {
      isOpen: true,
      begun,
      count: 0,
      isBlank: isBlank(begun),
      isNote: begun.internal,
      seen: latestOf(ticket),
      gathered,
      arrival: null,
    };
  },
  onPropsChange: (given, previous) => {
    // What a ticket brings along that becomes a part of this one is there for whoever opens it next.
    const arrived = Array.difference(arrivedIn(given), arrivedIn({ ...previous, ticket: given.ticket }));
    return latestOf(given.ticket) === latestOf(previous.ticket) && Array.isReadonlyArrayEmpty(arrived)
      ? undefined
      : Message.Refreshed({ arrived });
  },
  update: ($, message) => {
    const { model } = $;
    const { page, returned, ticket, written } = $.props;
    const { id: ticketId } = ticket;
    const begin = (begun: DraftInput, gathered: ReadonlyArray<Earlier>) => ({
      ...model,
      isOpen: true,
      begun,
      gathered,
      count: model.count + 1,
      isBlank: isBlank(begun),
      isNote: begun.internal,
      seen: latestOf(ticket),
    });
    const writing = (draft: DraftInput, gathered = model.gathered) =>
      Sheets.Wrote({ ticketId: page, draft, takesIn: Array.map(gathered, Sheets.stateOf) });
    return Message.match(message, {
      Wrote: ({ draft }) =>
        $.set({ ...model, isBlank: isBlank(draft), isNote: draft.internal }).send(Sheets.Sheets, writing(draft)),
      Took: ({ draft, gathered }) =>
        $.set({ ...model, gathered, arrival: null, isBlank: isBlank(draft), isNote: draft.internal }).send(
          Sheets.Sheets,
          writing(draft, gathered),
        ),
      WasOvertaken: () => $.emit(Events.Overtaken({ seen: model.seen })),
      Sent: ({ isKept: waits, rest, result, takesIn, wasNote }) => {
        const gathered = without(model.gathered, takesIn);
        const next = $.set(
          wasNote || !isBlank(rest) ? { ...model, gathered } : { ...model, gathered, isOpen: false, isBlank: true },
        )
          .emit(Events.Written({ isNote: wasNote }))
          .send(Sheets.Sheets, Sheets.Finished({ takesIn }));
        return result !== null
          ? next.send(Answering.Answering, Answering.Sent({ ticketId, sending: result }))
          : waits
            ? next
            : next.send(ToastProvider, told($.reads.words.messages.common.saved));
      },
      Began: ({ internal }) => begin({ ...blankDraft, internal }, []),
      Discarded: () => $.set(begin(blankDraft, [])).emit(Events.Discarded()).send(Sheets.Sheets, writing(blankDraft)),
      Refreshed: ({ arrived }) => {
        const known = model.isBlank ? { ...model, seen: latestOf(ticket) } : model;
        const added = without(arrived, [
          ...Array.map(model.gathered, Sheets.stateOf),
          ...Sheets.takenIn(Sheets.writtenHere(written, page)),
        ]);
        if (Array.isReadonlyArrayEmpty(added)) return known;
        return model.isOpen
          ? {
              ...known,
              seen: latestOf(ticket),
              arrival: {
                added,
                whole: without([...model.gathered, ...added], []),
                isBelow: returned?.isBelow ?? false,
              },
            }
          : begin(allOf(added), added);
      },
    });
  },
  // Once the answer is on its way the key begins the next one, and before it leads to the field.
  subscriptions: ({ model: { isOpen } }) => [
    !isOpen && HtmlSubscription.shortcuts([{ key: ticketKeys.reply, message: Message.Began({ internal: false }) }]),
  ],
  parts: () => ({}),
});

const KeeperMessage = UiSchema.TaggedEnum({
  Wrote: {},
  WasOvertaken: {},
  Arrived: { arrival: Arrival },
  WasExtended: { extended: Extended },
});
const KeeperEvents = UiSchema.TaggedEnum({ Joined: { draft: DraftInput }, Extended: chosen });

/** Tells the desk what is written in the form, and the form what comes into it from elsewhere. */
const Keeper = Html.component({
  name: "Keeper",
  props: Schema.Struct({ draft: DraftInput, isOvertaken: Schema.Boolean, extended: Schema.NullOr(Extended) }),
  model: Schema.Null,
  message: KeeperMessage,
  events: KeeperEvents,
  reads: {
    desk: {
      provider: Desk,
      optional: true,
      onChange: ({ arrival }) => (arrival === null ? undefined : KeeperMessage.Arrived({ arrival })),
    },
  },
}).make({
  init: () => null,
  onPropsChange: ({ draft, extended, isOvertaken }, previous) =>
    extended !== null && extended.number !== previous.extended?.number
      ? KeeperMessage.WasExtended({ extended })
      : isOvertaken && !previous.isOvertaken
        ? KeeperMessage.WasOvertaken()
        : Equal.equals(draft, previous.draft)
          ? undefined
          : KeeperMessage.Wrote(),
  update: {
    Wrote: ($) => $.send(Desk, Message.Wrote({ draft: $.props.draft })),
    WasOvertaken: ($) => $.send(Desk, Message.WasOvertaken()),
    WasExtended: ($, { extended: { cannedId, files, text } }) =>
      $.emit(KeeperEvents.Extended({ text, cannedId, files })),
    // The text and what stands in it are told at once: what the server is told to take away is somewhere else then.
    Arrived: ($, { arrival: { added, isBelow, whole } }) => {
      const { draft: now } = $.props;
      const { desk } = $.reads;
      const isUntouched = Equal.equals(now, desk?.begun);
      const draft = isBelow ? above(now, allOf(added)) : isUntouched ? allOf(whole) : above(allOf(added), now);
      const gathered = isUntouched ? whole : [...(desk?.gathered ?? []), ...added];
      return $.emit(KeeperEvents.Joined({ draft })).send(Desk, Message.Took({ draft, gathered }));
    },
  },
  view: (h) => h.span.attr("hidden", ""),
});

/** A moment as one says it on the same day, and later. */
export const spoken = ({ format, openedAt }: Pick<Wording, "format" | "openedAt">, at: DateTime.Utc) =>
  format.dayOf(at) === format.dayOf(openedAt) ? format.time(at) : format.instant(at);

/** Where they write, or begin the next message. */
const Place = Html.ref("Place", "section");

/** Draws it, within its composition. */
const Composer = Html.component({
  name: "Sheet",
  props,
  model: Schema.Struct({ extended: Schema.NullOr(Extended) }),
  message: Done,
  reads: { words: Words, texts: Texts, visit: Visit, sheets: Sheets.Sheets, desk: Desk },
  queries: {
    statuses: { query: ListStatuses, args: () => ({}) },
    colleagues: { query: ListColleagues, args: () => ({}) },
  },
})
  .make({
    init: () => ({ extended: null }),
    update: ($, message) =>
      message._tag === "Chose"
        ? {
            extended: {
              ...Struct.pick(message, ["text", "cannedId", "files"]),
              number: ($.model.extended?.number ?? 0) + 1,
            },
          }
        : message._tag === "Sent"
          ? // The field was as long as its text, so without it the page is much shorter.
            $.send(Desk, message).run(
              HtmlCommand.ScrollIntoView.make({ ref: Place, options: { block: "nearest" } }).pipe(Command.asNoop),
            )
          : $.send(Desk, message),
    view: (h, { extended }) => {
      const { begun, count, gathered, isBlank: isEmpty, isOpen, seen } = h.reads.desk;
      const { sheets, texts, visit, words } = h.reads;
      const { composer: own, ticket: about, tickets } = texts.support;
      const { common } = words.messages;
      const { departmentId, drafts, isBehind, page, ticket } = h.props;
      const { copies, id, language, requester } = ticket;
      const colleagues = Option.getOrElse(AsyncResult.value(h.queries.colleagues), Array.empty);
      const statuses = Option.getOrElse(AsyncResult.value(h.queries.statuses), Array.empty);
      const answered = Array.findFirst(statuses, (status) => status.id === "answered");

      const { email } = requester._tag === "Customer" ? (requester.contact ?? requester) : requester;
      // Whoever answers what is nobody's takes care of it.
      const taker = ticket.assignee ?? visit.session;
      const written = Sheets.writtenHere(sheets, page);
      const savedAt =
        written?.there?.at ??
        Array.match(drafts, { onEmpty: () => null, onNonEmpty: (all) => Array.max(all, byChange).changedAt });
      const isNowhere = written !== undefined && written.trouble !== null;
      const state = isNowhere
        ? h.span.class("late small").children(sheets.canKeep ? own.onDevice : own.lost)
        : isEmpty || savedAt === null
          ? null
          : h.span
              .class("faint small")
              .children(isBehind ? spoken(words, savedAt) : own.draftAt(spoken(words, savedAt)));

      // Whoever writes into the ticket is let in or not before anybody answers.
      const look = Array.some(ticket.replies, Struct.get("held")) ? "side" : "main";

      const next = () =>
        h.section
          .ref(Place)
          .class("row")
          .attr("aria-label", about.write)
          .children(
            Button(h, { label: about.answer, onPress: Done.Began({ internal: false }) }),
            Button(h, { label: about.note, onPress: Done.Began({ internal: true }) }),
          );
      const writing = () =>
        AnswerForm(h, {
          key: `${count}`,
          props: {
            success: null,
            subject: {
              id,
              number: ticket.number,
              seen: isBehind ? latestOf(ticket) : seen,
              takesIn: written === undefined ? Array.map(gathered, Sheets.stateOf) : Sheets.takenIn(written),
              loses: Sheets.holdingOf(sheets, written),
            },
            initial: {
              ...begun,
              canned: [],
              cannedFiles: [],
              status: null,
              assignee: null,
              enclosures: { files: [], limits: visit.site.files.messages },
            },
          },
          onEmit: {
            Sent: ({ about: { takesIn }, rest, result, values }) =>
              Done.Sent({
                result: soonOf(result),
                isKept: isKept(result),
                wasNote: values.internal,
                rest: Struct.pick(rest, ["message", "internal", "note"]),
                takesIn,
              }),
          },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const message = fields.cell("message");
            const internal = fields.cell("internal");
            const note = fields.cell("note");
            const canned = fields.cell("canned");
            const cannedFiles = fields.cell("cannedFiles");
            const isNote = internal.value;
            const { submission } = form;
            const isOvertaken =
              submission._tag === "Failed" &&
              submission.failure._tag === "Refused" &&
              submission.failure.rule === "ticket_changed";
            const ready = () =>
              ReadyTexts(h, {
                key: "ready",
                props: {
                  ticketId: id,
                  text: message.value,
                  label: own.ready,
                  names: { replies: texts.titles.CannedReplies, articles: texts.titles.Articles },
                },
                onEmit: { Inserted: ({ cannedId, files, text }) => Done.Chose({ text, cannedId, files }) },
              });
            const now = { message: message.value, internal: internal.value, note: note.value };
            return h.section
              .ref(Place)
              .class("composer", isNote && "message-note")
              .attr("aria-label", about.write)
              .children(
                form.control(h, "keeper", (within, tell) =>
                  Keeper(within, {
                    props: { draft: now, isOvertaken, extended },
                    onEmit: {
                      Joined: ({ draft: joined }) => tell({ ...form.whole.value, ...joined }),
                      Extended: ({ cannedId, files, text }) =>
                        tell({
                          ...form.whole.value,
                          message: text,
                          canned: Array.union(canned.value, Array.fromNullishOr(cannedId)),
                          cannedFiles: Array.union(cannedFiles.value, files),
                        }),
                    },
                  }),
                ),
                fields.form(
                  h.div.class("row-apart").children(
                    isBehind
                      ? h.h2(own.draft)
                      : form.control(h, internal.path, (within, tell) =>
                          Segments(within, {
                            label: about.write,
                            name: form.id(internal.path),
                            options: [
                              { value: "answer", label: about.answer },
                              { value: "note", label: about.note },
                            ],
                            value: isNote ? "note" : "answer",
                            onPick: (picked) => tell(internal.set(picked === "note")),
                          }),
                        ),
                    h.div.attr("role", "status").children(state),
                  ),
                  isBehind
                    ? null
                    : h.div.class("composer-to").children(
                        ...(isNote
                          ? [h.span(about.noteHint)]
                          : [
                              h.span.class("faint small").children(Breaking(h, about.recipient)),
                              h.span(words.format.list(Array.dedupe([email, ...copies]))),
                              language !== words.language && h.span.class("faint small").children(endonyms[language]),
                              h.a
                                .class("faint small")
                                .attr("href", StaffRoute.Ticket.href({ params: { id }, search: { form: "people" } }))
                                .children(about.copies),
                            ]),
                      ),
                  h.div.class("composer-text").children(
                    fields.writing(message, {
                      label: isNote ? about.note : about.answer,
                      hint:
                        isNote || visit.session === null || visit.session.signature === "" ? undefined : about.signed,
                      rows: 7,
                      isAwaited: count > 0,
                      shortcut: visit.hinted(ticketKeys.reply),
                      isOwn: true,
                      lang: isNote ? undefined : language,
                      ready: [
                        ...(isNote
                          ? [
                              readersOf(
                                texts,
                                colleagues,
                                { assigneeId: ticket.assignee?.id ?? null, departmentId },
                                visit.session,
                                {
                                  label: about.give.label,
                                  href: StaffRoute.Ticket.href({ params: { id }, search: { form: "hand" } }),
                                },
                              ),
                            ]
                          : []),
                        quotesIn(
                          words,
                          ticket.replies,
                          ({ author, name }) =>
                            name ?? { staff: about.staff, customer: about.customer, guest: about.guest }[author],
                        ),
                      ],
                      enclosures: fields.cell("enclosures"),
                      tools: ({ files, lists, preview }) =>
                        isNote ? [...lists, files, preview] : [ready(), files, ...lists, preview],
                    }),
                    fields.keptFiles(cannedFiles),
                    String.isNonEmpty(note.value) && fields.area(note, { label: about.note, rows: 2 }),
                  ),
                  isBehind || isNote
                    ? null
                    : h.div.class("composer-end").children(
                        h.div.class("composer-filed").children(
                          fields.optionalSelect(fields.cell("status"), {
                            label: tickets.state,
                            none: Option.match(answered, {
                              onNone: () => texts.support.actions.unchanged,
                              onSome: (status) => statusName(words, status),
                            }),
                            // A message does not make a ticket one that waits for staff.
                            options: statusesIn(
                              words,
                              Array.filter(
                                statuses,
                                ({ id: status, meaning }) => status !== "answered" && meaning !== "waiting",
                              ),
                            ),
                          }),
                          fields.optionalSelect(fields.cell("assignee"), {
                            label: tickets.assignee,
                            none: taker?.name ?? tickets.nobody,
                            options: [
                              ...pipe(
                                colleaguesIn(thoseAt(colleagues, departmentId), visit.session, tickets.me),
                                Array.filter(({ value }) => value !== taker?.id),
                              ),
                              { value: "nobody", label: tickets.nobody },
                            ],
                          }),
                        ),
                      ),
                  h.div
                    .class("composer-end composer-send")
                    .children(
                      isBehind && isOvertaken ? null : Outcome(h, words, submission),
                      h.div
                        .class("row")
                        .children(
                          ...(isBehind
                            ? [
                                isNote ? null : Submit(h, texts.support.newTicket.send, submission, look),
                                form.sends(Button(h, { label: own.asNote }), internal.set(true)),
                                Button(h, { label: own.discard, onPress: Done.Discarded() }),
                              ]
                            : isNote
                              ? [Submit(h, common.save, submission, look)]
                              : [
                                  Submit(h, texts.support.newTicket.send, submission, look),
                                  form.sends(
                                    Button(h, { label: own.sendAndClose }),
                                    fields.cell("status").set("closed"),
                                  ),
                                ]),
                        ),
                    ),
                ),
              );
          },
        });
      return h.div.class("as-is").children(isOpen ? writing() : next());
    },
  })
  .pipe(Component.provide([ListStatuses.layer, ListColleagues.layer, AddTicketNote.layer, SendAnswer.layer]));

/** The two of them. What was written in this window changes with every key, and only they are drawn anew for that. */
export const Writing = Html.component({
  name: "Writing",
  props,
  model: Schema.Null,
  message: Events,
  events: Events,
  reads: { written: { provider: Sheets.Sheets, report: (_, { page }) => page } },
}).make({
  init: () => null,
  update: ($, event) => $.emit(event),
  view: (h) =>
    Composition(h, {
      props: { ...h.props, written: h.reads.written },
      onEmit: {
        Written: ({ isNote }) => Events.Written({ isNote }),
        Overtaken: ({ seen }) => Events.Overtaken({ seen }),
        Discarded: () => Events.Discarded(),
      },
      view: () => Composer(h, { props: h.props }),
    }),
});
