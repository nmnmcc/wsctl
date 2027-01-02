/**
 * What staff see of a ticket. If others have written while they did, what was
 * said stands beside what was not sent.
 */
import { Array, DateTime, Option, pipe, Predicate, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { Button, DownloadButton, LinkButton } from "#components/Button";
import { Conversation, type Voice } from "#components/Conversation";
import { Doubting } from "#components/Doubt";
import { explain, Failure } from "#components/Failure";
import { Front } from "#components/Front";
import { GoingOn, goneTo } from "#components/GoingOn";
import { Loaded } from "#components/Loaded";
import { Log } from "#components/Log";
import { Page } from "#components/Page";
import { Around } from "#components/Place";
import { Prose, Unlinked } from "#components/Prose";
import { Beside, Detail, Figures, Part, PartLink } from "#components/Record";
import { Rights } from "#components/Rights";
import { Breaking, Facts, Moment, Notice, spoken, Status, Tag } from "#components/Show";
import { TicketBadge } from "#components/Status";
import { told } from "#components/Toasts";
import { undoable, undone } from "#components/Undo";
import * as Wish from "#components/Wish";
import { Words } from "#components/Words";
import { Drafts, Unsent } from "#domain/Drafts";
import { ActivityId, TicketId, TicketReplyId } from "#domain/Ids";
import { inFrontOf } from "#domain/PluginPages";
import { addressIn } from "#domain/Site";
import {
  isLatestFirst,
  type StaffReplyView,
  StaffTicketView,
  TicketEdit,
  type TicketEvent,
  type TicketFiling,
} from "#domain/Support";
import { activityText } from "#localization/ActivityText";

import * as Answering from "../../Answering.ts";
import { addresses, commands } from "../../Client.ts";
import { Sticking } from "../../CustomerBar.ts";
import { CustomerLink, ServiceLink } from "../../Links.ts";
import { NotesAbout } from "../../NotesAbout.ts";
import { PluginSections } from "../../PluginPages.ts";
import { StaffRoute, TicketForm } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Billing } from "./Billing.ts";
import { ClosedCourse, ClosedFigures, closerOf } from "./Closed.ts";
import { Writing } from "./Composer.ts";
import { Describing } from "./Describing.ts";
import { type Choices, choices, choicesLayer, DueBy, isSeenBy, latestOf } from "./Desk.ts";
import { EditTicket, Filing, filingOf } from "./Filing.ts";
import { Formers } from "./Formers.ts";
import { HandingOver } from "./HandingOver.ts";
import { HeldMail } from "./HeldMail.ts";
import { IssuesAt } from "./IssuesAt.ts";
import { Merging } from "./Merging.ts";
import { MessageMenu } from "./MessageMenu.ts";
import { Online } from "./Online.ts";
import { People } from "./People.ts";
import { Planning, Plans } from "./Plans.ts";
import { Redacting } from "./Redacting.ts";
import { Related } from "./Related.ts";
import { Strangers } from "./Strangers.ts";
import { TicketCustomer } from "./TicketCustomer.ts";
import { Filling, hasFields, TicketFields } from "./TicketFields.ts";
import { TicketMenu } from "./TicketMenu.ts";

class FindWaiting extends UiHttpApi.CommandService<FindWaiting>()("staff/FindWaiting", {
  ...commands,
  invalidates: () => [],
  group: "staffTickets",
  endpoint: "nextWaiting",
}) {}

const Message = UiSchema.TaggedEnum({
  Changed: { filing: TicketEdit },
  /** The question whether to give the ticket away is answered. */
  Kept: {},
  Given: {},
  Filed: {},
  Failed: { filing: TicketEdit, before: TicketEdit, failure: Failure },
  TookBack: {},
  /** What was in front of the page is done. */
  Finished: {},
  /** Somebody else takes care of it now, perhaps in another department. */
  HandedOver: { isAway: Schema.Boolean },
  Written: { isNote: Schema.Boolean },
  /** An answer has come back unsent. */
  CameBack: { ticketId: TicketId, unsent: Schema.NullOr(Unsent) },
  /** One was refused, as something has happened since they knew this of the ticket. */
  Overtaken: { seen: Schema.NullOr(ActivityId) },
  /** What was not sent is thrown away. */
  Discarded: {},
  Recalled: {},
  /** The ticket with which to go on. */
  Found: { next: Schema.NullOr(TicketId) },
  Removed: {},
});

const { Ticket: address } = Router.navigable(StaffRoute);

/** Why one of them was not sent, if one came back. */
const unsentOf = (drafts: Drafts["own"]): Unsent | null =>
  Option.getOrNull(Array.findFirst(Array.map(drafts, Struct.get("unsent")), Predicate.isNotNull));

/** What whoever asked has said last, unless it is all that was said so far. */
const lastAsked = (replies: ReadonlyArray<StaffReplyView>) =>
  pipe(
    isLatestFirst(replies) ? Array.reverse(replies) : replies,
    Array.drop(1),
    Array.findLast(({ author }) => author !== "staff"),
    Option.match({ onNone: () => null, onSome: Struct.get("id") }),
  );

export const Talk = Html.component({
  name: "Talk",
  props: Schema.Struct({
    /** The ticket of the address, which may be a part of the one that is there. */
    page: TicketId,
    ticket: StaffTicketView,
    drafts: Drafts,
    /** Whether it could not be loaded again. */
    isStale: Schema.Boolean,
    search: Schema.Struct({
      form: Schema.optionalKey(TicketForm),
      reply: Schema.optionalKey(TicketReplyId),
      ...inFrontOf,
    }),
  }),
  model: Schema.Struct({
    /** Why what they have written was not sent, and since when others have been faster. */
    unsent: Schema.NullOr(Unsent),
    /** What was changed about how it is filed. */
    wish: Wish.Wish(TicketEdit),
    /** The change that takes the ticket out of sight, and is asked for once more. */
    asked: Schema.NullOr(TicketEdit),
    /** Whether they do not see it any more, so that nothing of it is kept. */
    isGone: Schema.Boolean,
    /** The message with which they begin to read. What comes later moves nothing while they write. */
    opensAt: Schema.NullOr(TicketReplyId),
  }),
  message: Message,
  reads: {
    around: Around,
    words: Words,
    texts: Texts,
    visit: Visit,
    rights: Rights,
    going: GoingOn,
    answering: {
      provider: Answering.Answering,
      report: (_, { drafts, ticket }) => ({ ticketId: ticket.id, sending: drafts.sending }),
      onChange: ({ returned }) =>
        returned === null
          ? undefined
          : Message.CameBack({ ticketId: returned.ticketId, unsent: unsentOf(returned.drafts) }),
    },
  },
  queries: choices,
})
  .make({
    init: ($) => ({
      unsent: unsentOf($.props.drafts.own),
      wish: Wish.none,
      asked: null,
      isGone: false,
      opensAt: lastAsked($.props.ticket.replies),
    }),
    update: ($, message) => {
      const { model } = $;
      const { ticket } = $.props;
      const { wish } = model;
      const { around, going, visit, words } = $.reads;
      const { id } = ticket;
      const filed = Wish.shown(filingOf(ticket), wish, going);
      /** The next ticket of the list that this one stands beside, or the list. */
      const away = goneTo(around.beside?.next ?? StaffRoute.Tickets.href());

      /** Whether somebody who files it like that sees it no more, as neither it nor its department is theirs. */
      const isAway = ({ assigneeId, departmentId }: TicketFiling) =>
        assigneeId !== visit.session?.id &&
        !isSeenBy(
          visit.session,
          Option.getOrElse(AsyncResult.value($.queries.departments), () => []),
          departmentId,
        );
      const file = (filing: TicketEdit, canBeTakenBack: boolean) => {
        const change = { params: { id }, payload: { ...filing, seen: latestOf(ticket) } };
        const next = Wish.wished(filingOf(ticket), wish, going, filing);
        const { before } = next;
        return $.set({ ...model, asked: null, wish: { ...next, before: canBeTakenBack ? before : null } }).run(
          EditTicket.make(change).pipe(
            Command.match({
              onSuccess: () => Message.Filed(),
              onFailure: (failure) => Message.Failed({ filing, before, failure }),
            }),
          ),
        );
      };
      const landed = { ...model, wish: Wish.granted(wish, going) };

      return Message.match(message, {
        Changed: ({ filing }) => (isAway({ ...filed, ...filing }) ? { ...model, asked: filing } : file(filing, true)),
        Kept: () => ({ ...model, asked: null }),
        Given: () => (model.asked === null ? model : file(model.asked, false)),
        Filed: () =>
          isAway(filed)
            ? $.set({ ...landed, isGone: true })
                .send(GoingOn, away)
                .send(ToastProvider, told(words.messages.common.saved))
            : $.set(landed).send(
                ToastProvider,
                wish.before === null ? told(words.messages.common.undone) : undoable(words, id),
              ),
        Failed: ({ before, failure, filing }) =>
          $.set({ ...model, wish: Wish.refused(wish, going, filing, before) }).send(
            ToastProvider,
            told(explain(failure, words)),
          ),
        TookBack: () => (wish.before === null ? model : file(wish.before, false)),
        Finished: () => $.run(address.push({ params: { id } }).pipe(Command.asNoop)),
        HandedOver: ({ isAway: isElsewhere }) =>
          isElsewhere
            ? $.set({ ...model, isGone: true }).send(GoingOn, away)
            : $.send(GoingOn, goneTo(StaffRoute.Ticket.href({ params: { id } }))),
        CameBack: ({ ticketId, unsent }) => (ticketId === id && unsent !== null ? { ...model, unsent } : model),
        Overtaken: ({ seen }) => ({
          ...model,
          unsent: {
            rule: "ticket_changed" as const,
            since: pipe(
              Array.findFirst(ticket.events, (event) => event.id === seen),
              Option.match({ onNone: () => ticket.createdAt, onSome: ({ createdAt }) => createdAt }),
            ),
          },
        }),
        Discarded: () => ({ ...model, unsent: null }),
        Recalled: () => $.send(Answering.Answering, Answering.TookBack({ ticketId: id })),
        Written: ({ isNote }) => {
          const known = { ...model, unsent: null };
          // Beside a list, whoever has answered goes on in that list.
          const then = isNote || around.beside !== null ? "stay" : (visit.session?.afterAnswer ?? "stay");
          return then === "stay"
            ? known
            : then === "list"
              ? $.set(known).send(GoingOn, away)
              : $.set(known).run(
                  FindWaiting.make({}).pipe(
                    Command.match({
                      onSuccess: (next) => Message.Found({ next }),
                      onFailure: () => Message.Found({ next: null }),
                    }),
                  ),
                );
        },
        // If nothing waits any more, the list shows that.
        Found: ({ next }) =>
          next === null ? $.send(GoingOn, away) : $.run(address.push({ params: { id: next } }).pipe(Command.asNoop)),
        Removed: () => ({ ...model, isGone: true }),
      });
    },
    subscriptions: ({ props }) => [undone(props.ticket.id, () => Message.TookBack())],
    view: (h, { asked, isGone, opensAt, unsent, wish }) => {
      const { answering, around, going, rights, texts, visit, words } = h.reads;
      const { beside } = around;
      const { composer, plans, ticket: own, tickets } = texts.support;
      const { common, vocabulary } = words.messages;
      const { drafts, isStale, search, ticket } = h.props;
      const { canned, colleagues, departments, placeholders, statuses } = h.queries;
      const { id, requester } = ticket;
      const unadmitted = Array.filter(ticket.replies, Struct.get("held"));
      const seen = latestOf(ticket);
      const sent = answering.sent?.ticketId === id ? answering.sent.sending : null;
      // Once the server tells of the same answer, it also knows how the ticket was filed since then.
      const sending =
        sent === null || (drafts.sending !== null && DateTime.Equivalence(drafts.sending.sendsAt, sent.sendsAt))
          ? drafts.sending
          : sent;
      const asking = requester._tag === "Customer" ? (requester.contact ?? requester) : requester;
      const roles = { staff: own.staff, customer: own.customer, guest: own.guest };
      const filed = filingOf(ticket);
      const filing = Wish.shown(
        // It says already what it is in a moment.
        sending === null
          ? filed
          : { ...filed, assigneeId: sending.assigneeId, status: sending.status ?? ticket.status.id },
        wish,
        going,
      );

      const voiceOf = ({ author, held, internal, name }: StaffReplyView): Voice => ({
        side: internal || held ? "note" : author === "staff" ? "staff" : "requester",
        name: name ?? roles[author],
        role: internal ? own.note : held ? own.held.role : name === null ? null : roles[author],
      });

      const lineOf = ({ activity, actor, createdAt, id: event, name }: TicketEvent) => ({
        key: event,
        when: words.format.instant(createdAt),
        who: name ?? vocabulary.actorKind[actor],
        what: activityText(h.reads.words, activity),
      });
      const since = <A extends { readonly createdAt: DateTime.Utc }>(all: ReadonlyArray<A>): ReadonlyArray<A> =>
        unsent === null ? [] : Array.filter(all, ({ createdAt }) => DateTime.isGreaterThan(createdAt, unsent.since));
      const said = since(ticket.replies);
      const done = Array.filter(
        since(ticket.events),
        ({ activity, isOwn }) => !isOwn && activity._tag !== "TicketReplied" && activity._tag !== "TicketNoted",
      );

      const below = (reply: StaffReplyView) =>
        h.div.class("stack").children(
          reply.isUseful !== null && h.p.class("small").children(reply.isUseful ? own.useful : own.useless),
          reply.editedAt !== null &&
            h.p.class("faint small").children(common.conversation.edited, " ", Moment(h, words, reply.editedAt)),
          reply.held &&
            HeldMail(h, {
              key: reply.id,
              props: { mail: { id, reply: reply.id }, isNext: reply.id === unadmitted[0]?.id },
            }),
        );

      const change = (label: string, next: TicketEdit) =>
        rights.may() && Button(h, { label, onPress: Message.Changed({ filing: next }) });

      const status = Option.getOrElse(
        Array.findFirst(
          Option.getOrElse(AsyncResult.value(statuses), () => []),
          (one) => one.id === filing.status,
        ),
        () => ticket.status,
      );

      const offers = AsyncResult.all({ canned, colleagues, departments, statuses, placeholders });
      const finished = () => Message.Finished();
      /** The form in front of the page that the address names. */
      const front = (offered: Choices) => {
        const { form } = search;
        if (form === "description") {
          return {
            title: own.describe,
            form: Describing(h, {
              props: { ticketId: id, subject: ticket.subject },
              onEmit: { Described: finished },
            }),
          };
        }
        if (form === "fields") {
          return {
            title: own.fields,
            form: Filling(h, { props: { ticketId: id, fields: ticket.fields, seen }, onEmit: { Filled: finished } }),
          };
        }
        if (form === "hand") {
          return {
            title: own.give.question,
            form: HandingOver(h, {
              props: { ticket, seen, departments: offered.departments },
              onEmit: { HandedOver: ({ isAway }) => Message.HandedOver({ isAway }) },
            }),
          };
        }
        if (form === "people") {
          return {
            title: texts.support.people.title,
            form: People(h, {
              props: { ticket, seen, colleagues: offered.colleagues },
              onEmit: { Involved: finished },
            }),
          };
        }
        if (form === "merge") {
          return {
            title: texts.support.merging.title,
            form: Merging(h, { props: { ticket } }),
          };
        }
        if (form === "plan") {
          return {
            title: plans.add,
            form: Planning(h, {
              props: { ticket },
              onEmit: { Planned: finished },
            }),
          };
        }
        return form === "bill" && requester._tag === "Customer"
          ? {
              title: texts.titles.NewBillable,
              form: Billing(h, {
                props: { ticketId: id, email: requester.email },
                onEmit: { Billed: finished },
              }),
            }
          : { title: null, form: null };
      };
      const fronts = (offered: Choices) => {
        const { form, title } = front(offered);
        return Front(h, { key: "form", props: { name: "form", title }, slots: { form } });
      };
      const redactedIn = Option.getOrUndefined(Array.findFirst(ticket.replies, (reply) => reply.id === search.reply));

      const asksToGive = Doubting(h, words, {
        doubt: { question: own.give.question, consequence: own.give.consequence },
        isBad: true,
        isOpen: asked !== null,
        label: own.give.label,
        onClosed: Message.Kept(),
        onConfirmed: Message.Given(),
      });

      const log = Part(h, { title: own.history }, Log(h, Array.map(ticket.events, lineOf)));

      const customerId = requester._tag === "Customer" ? requester.id : null;
      const isClosed = ticket.status.id === "closed";
      const closer = isClosed ? closerOf(ticket) : null;
      const opinion =
        ticket.opinion !== null &&
        Part(
          h,
          { title: own.opinion },
          Facts(h, [
            ...Array.map(
              ticket.opinion.scores,
              ({ name, score }) => [name, score === null ? null : vocabulary.rating[score]] as const,
            ),
            [own.ratedAt, ticket.ratedAt === null ? null : Moment(h, words, ticket.ratedAt)],
          ]),
          Unlinked(h, ticket.opinion.comment),
        );
      const waiting = unadmitted.length;
      const aside = [
        Online(h, { props: { page: h.props.page, ticketId: id, others: drafts.others } }),
        waiting > 0 &&
          Strangers(h, { props: { ticketId: id, customerId, participants: [asking.email, ...ticket.copies] } }),
        Loaded(h, words, offers, (offered) =>
          h.div.class("stack stack-l").children(
            Filing(h, {
              props: { filing, assignee: ticket.assignee, customerId, choices: offered, isBrief: beside !== null },
              onEmit: { Changed: ({ filing: next }) => Message.Changed({ filing: next }) },
            }),
            beside === null &&
              hasFields(ticket) &&
              TicketFields(h, { props: Struct.pick(ticket, ["id", "fields", "keptFields"]) }),
          ),
        ),
        requester._tag === "Customer" &&
          TicketCustomer(h, {
            props: {
              customer: Struct.pick(requester, ["id", "name"]),
              contact: requester.contact?.name ?? null,
              email: asking.email,
              userId: ticket.userId,
              ticketId: id,
              isBrief: beside !== null,
            },
          }),
      ] as const;
      const further = [
        Plans(h, { props: { ticketId: id, plans: ticket.plans } }),
        Related(h, { props: { ticketId: id, customerId, ...Struct.pick(ticket, ["fees", "invoices"]) } }),
        NotesAbout(h, { props: { about: { _tag: "Ticket", id } } }),
        !isClosed && opinion,
        Array.some(ticket.former, ({ separable }) => separable !== null) &&
          Formers(h, { props: { former: ticket.former } }),
        (Array.isReadonlyArrayNonEmpty(ticket.former) ||
          Array.isReadonlyArrayNonEmpty(ticket.watchers) ||
          closer !== null) &&
          Part(
            h,
            { title: own.about },
            Facts(h, [
              [
                common.conversation.formerNumbers(words.format.count(ticket.former.length)),
                words.format.list(Array.map(ticket.former, ({ number }) => number)),
              ],
              [own.watchers, words.format.list(Array.map(ticket.watchers, ({ name }) => name))],
              [own.closer, closer],
            ]),
          ),
      ] as const;

      /** Which of the messages it is, from the first one on, so that no two are called alike. */
      const placeOf = (reply: StaffReplyView) => Array.countBy(ticket.replies, ({ id: one }) => one <= reply.id);

      const conversation = (replies: ReadonlyArray<StaffReplyView>) =>
        Conversation(h, words, replies, {
          voice: voiceOf,
          isWaiting: ({ held }) => held,
          // On a page of its own the title comes first.
          opensAt: beside === null ? null : opensAt,
          href: (file) => addressIn(visit.site, addresses.staffTickets.download({ params: { id: file } })),
          actions: (reply) =>
            MessageMenu(h, {
              key: reply.id,
              props: {
                ticketId: id,
                reply,
                label: own.ofMessage(voiceOf(reply).name, words.format.number(placeOf(reply))),
                isOnly: ticket.replies.length === 1,
              },
            }),
          below,
        });
      /** An answer that goes out in a moment stands where it will. */
      const onItsWay =
        sending !== null &&
        h.div
          .class("message", sending.internal ? "message-note" : "message-staff")
          .children(
            h.div
              .class("row-apart")
              .children(
                h.strong(visit.session?.name),
                rights.may() && Button(h, { label: common.undo, look: "text", onPress: Message.Recalled() }),
              ),
            Prose(h, sending.message),
          );
      const isFirst = isLatestFirst(ticket.replies);

      const composed = {
        page: h.props.page,
        ticket,
        departmentId: filing.departmentId,
        drafts: drafts.own,
        returned: answering.returned,
        isBehind: unsent !== null,
      };

      const talk = [
        h.div
          .class("talk stack")
          .attrs({ role: "group", "aria-label": common.conversation.label })
          .children(
            ...(unsent === null
              ? [isFirst && onItsWay, conversation(ticket.replies), !isFirst && onItsWay]
              : [
                  Array.isReadonlyArrayNonEmpty(said) && Part(h, { title: composer.newMessages }, conversation(said)),
                  Array.isReadonlyArrayNonEmpty(done) &&
                    Part(h, { title: composer.changes }, Log(h, Array.map(done, lineOf))),
                ]),
          ),
        isStale && Notice(h, "warn", common.conversation.stale).attr("role", "status"),
        !isGone &&
          rights.may() &&
          Writing(h, {
            props: composed,
            onEmit: {
              Written: ({ isNote }) => Message.Written({ isNote }),
              Overtaken: ({ seen: known }) => Message.Overtaken({ seen: known }),
              Discarded: () => Message.Discarded(),
            },
          }),
      ] as const;
      const last = Array.reduce(said, unsent?.since ?? ticket.createdAt, (latest, { createdAt }) =>
        DateTime.isGreaterThan(createdAt, latest) ? createdAt : latest,
      );
      const notice =
        unsent !== null &&
        Notice(
          h,
          "warn",
          Array.isReadonlyArrayNonEmpty(said)
            ? h.span(composer.overtaken(spoken(words, last)))
            : h.div.children(h.strong(composer.unsent), h.div(words.messages.rule[unsent.rule])),
        ).attr("role", "status");

      const troubled = status.id !== "closed" && IssuesAt(h, { props: { ticketId: id } });

      /** What can be done with it, wherever it stands. With the menu it has its keys. */
      const deeds = [
        status.id !== "closed" &&
          rights.may() &&
          LinkButton(h, {
            label: own.give.label,
            href: StaffRoute.Ticket.href({ params: { id }, search: { form: "hand" } }),
          }),
        status.meaning === "done" ? change(own.reopen, { status: "open" }) : change(own.close, { status: "closed" }),
        status.id === "closed" &&
          DownloadButton(h, visit.site, {
            label: texts.billing.pdf,
            path: addresses.staffTickets.document({ params: { id } }),
          }),
        TicketMenu(h, { props: { ticket }, onEmit: { Removed: () => Message.Removed() } }),
      ] as const;

      const held = waiting > 0 && Status(h, "warn", own.held.waiting(words.format.count(waiting)));

      /** All that there is to it. */
      const whole = <T extends View.Children<typeof Message.Type>[number]>(title: T) =>
        Detail(
          h,
          {
            title,
            state: h.div
              .class("row")
              .children(
                TicketBadge(h, words, status),
                held,
                filing.priority === "high" && Status(h, "bad", tickets.urgency.high),
                filing.pinned && Tag(h, null, tickets.pinned),
                ...Array.map(answering.present, ({ id: colleague, name, writes }) =>
                  writes === null
                    ? null
                    : h.span.key(colleague).children(Status(h, "info", texts.support.online.isWriting(name))),
                ),
                h.span.class("faint number").children(ticket.number),
              ),
            actions: deeds,
            timeline: status.id === "closed" && ClosedCourse(h, { texts, words }, ticket),
            figures:
              status.id === "closed"
                ? ClosedFigures(h, { texts, words }, visit, ticket)
                : Figures(h, [
                    requester._tag === "Customer"
                      ? [texts.titles.Customer, CustomerLink(h, words, visit, requester)]
                      : [own.guest, requester.name],
                    [
                      texts.support.newTicket.email,
                      requester._tag === "Guest"
                        ? h.a.attr("href", `mailto:${requester.email}`).children(Breaking(h, requester.email))
                        : null,
                    ],
                    [own.answerBy, ticket.dueAt === null ? null : DueBy(h, words, ticket.dueAt)],
                    [own.opened, Moment(h, words, ticket.createdAt)],
                    [own.source, own.sources[ticket.source]],
                    [own.service, ticket.service === null ? null : ServiceLink(h, words, visit, ticket.service)],
                  ]),
            notices: [troubled, Sticking(h, customerId), notice],
            // What the help was worth is what there is to know once it is over.
            aside: unsent === null ? [isClosed && opinion, ...aside, ...further] : [],
          },
          ...talk,
          unsent === null && log,
          ...PluginSections(
            h,
            visit,
            { _tag: "Ticket", id },
            StaffRoute.Ticket({ params: { id: h.props.page }, search }),
          ),
        );
      /** Beside a list, what somebody needs who goes through one after the other. The way to all else is there too. */
      const brief = <T extends View.Children<typeof Message.Type>[number]>(
        title: T,
        open: { readonly label: string; readonly href: string },
      ) =>
        h.article
          .class("stack stack-l")
          .children(
            h.header
              .class("card stack stack-s")
              .children(
                h.div
                  .class("row-apart")
                  .children(
                    h.span.class("faint small").children(ticket.number),
                    h.div.class("row").children(PartLink(h, words, { ...open, of: ticket.number }), ...deeds),
                  ),
                title,
                h.div.class("row").children(TicketBadge(h, words, status), held),
                ticket.dueAt !== null &&
                  h.p
                    .class("row")
                    .children(h.span.class("faint small").children(tickets.dueAt), DueBy(h, words, ticket.dueAt)),
              ),
            troubled,
            Sticking(h, customerId),
            notice,
            Beside(h, unsent === null ? aside : [], ...talk),
          );

      return Page(h, {
        props: { title: ticket.subject },
        view: (page) =>
          h.div.class("as-is", unsent !== null && "overtaken").children(
            beside === null ? whole(page.title(h.h1)) : brief(page.title(h.h1), beside.open),
            asksToGive,
            Option.match(AsyncResult.value(offers), { onNone: () => null, onSome: fronts }),
            Front(h, {
              key: "reply",
              props: { name: "reply", title: redactedIn === undefined ? null : own.redact },
              slots: {
                form:
                  redactedIn === undefined
                    ? null
                    : Redacting(h, {
                        props: { ticketId: id, replies: ticket.replies, first: redactedIn },
                        onEmit: { Redacted: finished },
                      }),
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([choicesLayer, EditTicket.layer, FindWaiting.layer]));
