/** Until when a code from a mail is good, from where it comes, and when there can be another. */
import { DateTime } from "effect";
import type { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { Countdown } from "#components/Countdown";
import type { Failure } from "#components/Failure";
import type { Wording } from "#components/Words";
import type { BegunSignIn } from "#domain/Credentials";

/** Whether nobody can try the code any more, however long it would have been valid. */
export const isSpent = (failure: Failure): boolean => failure._tag === "Refused" && failure.triesLeft === 0;

/** Before that, a mail may still be on its way. */
const patience = { minutes: 1 };

interface Again<M> {
  readonly isBusy: boolean;
  readonly onPress: M;
}

/** Has another code sent. */
export const SendAgain = <M>(
  h: Html.H<M>,
  { messages }: Pick<Wording, "messages">,
  look: "main" | "text",
  again: Again<M>,
) => Button(h, { label: messages.entrance.code.send, look, ...again });

export const SentCode = <M>(
  h: Html.H<M>,
  words: Pick<Wording, "format" | "messages">,
  {
    expiresAt,
    sender,
    sentAt,
  }: Pick<Extract<BegunSignIn, { readonly _tag: "Code" }>, "expiresAt" | "sender" | "sentAt">,
  again: Again<M>,
) => {
  const { format, messages } = words;
  const own = messages.entrance.code;
  return h.dl.class("facts").children(
    h.dt(own.valid),
    Countdown(h, {
      key: "valid",
      props: { until: expiresAt },
      view: ({ seconds }) =>
        h.dd
          .attr("role", "timer")
          .children(seconds !== null && (seconds === 0 ? own.isOver : own.left(format.countdown(seconds)))),
    }),
    sender !== null && [h.dt(own.sender), h.dd(sender)],
    h.dt(own.again),
    Countdown(h, {
      key: "again",
      props: { until: DateTime.addDuration(sentAt, patience) },
      view: ({ seconds }) =>
        h.dd.children(
          seconds === 0
            ? SendAgain(h, words, "text", again)
            : seconds !== null && h.span.class("faint").children(own.againIn(format.countdown(seconds))),
        ),
    }),
  );
};
