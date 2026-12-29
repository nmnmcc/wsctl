/** The tickets that have become a part of this one, for as long as each can be made a ticket of its own again. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Lines } from "#components/Lines";
import { Part } from "#components/Record";
import { Words } from "#components/Words";
import { TicketId } from "#domain/Ids";
import { FormerTicket } from "#domain/Support";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

export class SeparateTickets extends UiHttpApi.CommandService<SeparateTickets>()("staff/SeparateTickets", {
  ...commands,
  group: "staffTickets",
  endpoint: "separate",
}) {}

const SeparateButton = Action.make("SeparateButton", TicketId, {
  command: SeparateTickets,
  args: (id) => ({ payload: { tickets: [id] } }),
});

export const Formers = Html.component({
  name: "Formers",
  props: Schema.Struct({ former: Schema.Array(FormerTicket) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts, words: Words },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const own = texts.support.merging.former;
      const lines = Array.flatMap(h.props.former, ({ id, number, separable }) =>
        separable === null
          ? []
          : [
              {
                key: id,
                name: separable.subject,
                about: own.until(number, words.format.day(separable.until)),
                end: SeparateButton(h, {
                  key: id,
                  props: {
                    subject: id,
                    label: own.separate,
                    look: "text",
                    doubt: { question: own.question(number), consequence: own.consequence },
                    success: own.done,
                  },
                }),
              },
            ],
      );
      return Part(h, { title: own.title }, Lines(h, own.title, lines));
    },
  })
  .pipe(Component.provide(SeparateTickets.layer));
