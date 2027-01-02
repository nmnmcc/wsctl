/** The messages of a ticket, as both sides read them, in the order that they come in. What is long past is folded up. */
import { Array, Option } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { AttachmentId } from "#domain/Ids";
import type { TicketTalk } from "#domain/Projects";
import { isLatestFirst, type ReplyView } from "#domain/Support";

import { Attached } from "./Attached.ts";
import { InSight } from "./InSight.ts";
import { Prose, Unlinked } from "./Prose.ts";
import { Moment } from "./Show.ts";
import { Unfold } from "./Unfold.ts";
import type { Wording } from "./Words.ts";

/** So many of the last messages are shown at first. */
const recent = 5;

export interface Voice {
  readonly name: string;
  /** What someone is in the conversation. */
  readonly role: string | null;
  /** Whether staff say it, or whoever asked, or it is a note that whoever asked never sees. */
  readonly side: "note" | "requester" | "staff";
}

export const Conversation = <
  M,
  A extends ReplyView,
  C extends View.Children<M>[number],
  D extends View.Children<M>[number],
>(
  h: Html.H<M>,
  words: Wording,
  replies: ReadonlyArray<A>,
  {
    actions,
    below,
    href,
    isWaiting,
    opensAt = null,
    voice,
  }: {
    readonly voice: (reply: A) => Voice;
    /** Whether something is still to be decided about a message, so that it is never folded up. */
    readonly isWaiting: (reply: A) => boolean;
    /** The message with which whoever opens the conversation begins to read, if that is not where it begins. */
    readonly opensAt?: A["id"] | null;
    /** Where a file can be had. */
    readonly href: (file: AttachmentId) => string;
    /** What can be done with a message, or nothing. */
    readonly actions: (reply: A) => D;
    /** What stands under a message, such as the question how good it was. */
    readonly below: (reply: A) => C;
  },
) => {
  const { format, messages } = words;
  const own = messages.common.conversation;

  const entry = (reply: A) => {
    const { name, role, side } = voice(reply);
    return h.li
      .key(reply.id)
      .class(`message message-${side}`)
      .children(
        h.div.class("row-apart").children(
          h.div.class("row").children(
            reply.id === opensAt
              ? InSight(h, {
                  key: reply.id,
                  props: { block: "start" },
                  view: (here) => here.name(h.span).children(h.strong(name)),
                })
              : h.strong(name),
            role !== null && h.span.class(side === "note" ? "badge badge-warn" : "faint small").children(role),
          ),
          h.div
            .class("message-end")
            .children(h.span.class("faint small").children(Moment(h, words, reply.createdAt)), actions(reply)),
        ),
        reply.notation === "plain"
          ? h.p.class("written").children(reply.message)
          : reply.author === "staff"
            ? Prose(h, reply.message)
            : Unlinked(h, reply.message),
        Attached(h, words, reply.attachments, href),
        below(reply),
      );
  };

  const isReversed = isLatestFirst(replies);
  const sinceFirst = Option.match(Array.findFirstIndex(isReversed ? Array.reverse(replies) : replies, isWaiting), {
    onNone: () => 0,
    onSome: (before) => replies.length - before,
  });
  const inSight = Math.max(recent, sinceFirst);
  const latest = isReversed ? Array.take(replies, inSight) : Array.takeRight(replies, inSight);
  const earlier = isReversed ? Array.drop(replies, inSight) : Array.dropRight(replies, inSight);
  const inView = h.div
    .attrs({ role: "log", "aria-label": own.label })
    .children(h.ol.class("conversation").children(...Array.map(latest, entry)));
  return h.div
    .class("stack")
    .children(
      isReversed && inView,
      Array.isReadonlyArrayNonEmpty(earlier) &&
        Unfold(
          h,
          own.earlier(format.number(earlier.length)),
          h.ol.class("conversation").children(...Array.map(earlier, entry)),
        ),
      !isReversed && inView,
    );
};

/**
 * What was written in a ticket before its work became the project that somebody looks at. It opens by its title, as the
 * project has a conversation of its own.
 */
export const TalkBefore = <M, C extends View.Children<M>[number]>(
  h: Html.H<M>,
  words: Wording,
  { number, replies }: TicketTalk,
  {
    link,
    ...each
  }: {
    /** What leads to the ticket. */
    readonly link: C;
    readonly voice: (reply: ReplyView) => Voice;
    readonly href: (file: AttachmentId) => string;
  },
) =>
  Unfold(
    h,
    words.messages.common.conversation.ofTicket(number, words.format.number(replies.length)),
    h.div
      .class("stack")
      .children(
        h.p(link),
        Conversation(h, words, replies, { ...each, isWaiting: () => false, actions: () => null, below: () => null }),
      ),
  ).key(number);
