/** The console of a machine: its screen and keyboard, to which its provider lets one browser for once. */
import { Schema } from "effect";
import { Component, Mount, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Button } from "#components/Button";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Status } from "#components/Show";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { ConsoleAccess } from "#domain/Machines";
import { OwnServiceView } from "#domain/Services";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { titleOf } from "./Frame.ts";
import { Report, Screen } from "./Screen.ts";

class OpenConsole extends UiHttpApi.CommandService<OpenConsole>()("customer/OpenConsole", {
  ...commands,
  group: "services",
  endpoint: "console",
  // Nothing that the page shows is another afterwards.
  invalidates: () => [],
}) {}

const OpenButton = Action.make("OpenConsoleButton", ServiceId, {
  command: OpenConsole,
  args: (id) => ({ params: { id } }),
});

const Model = Schema.Struct({
  /** What was given for this time. Nothing before, and again once it is over. */
  access: Schema.NullOr(Schema.toType(ConsoleAccess)),
  state: Schema.Literals(["closed", "connecting", "connected", "refused", "ended"]),
  presses: Schema.Int,
});

const Message = UiSchema.TaggedEnum({
  Given: { access: Schema.toType(ConsoleAccess) },
  Reported: { report: Report },
  Pressed: {},
  Closed: {},
});

export const MachineConsole = Html.component({
  name: "MachineConsole",
  props: Schema.Struct({ service: OwnServiceView }),
  model: Model,
  message: Message,
  reads: { words: Words, texts: Texts },
  // What lets somebody in works only once, and has no place in the history of the browser.
  restore: false,
})
  .make({
    init: () => ({ access: null, state: "closed", presses: 0 }),
    update: {
      Given: (_, { access }) => ({ access, state: "connecting", presses: 0 }),
      Reported: ($, { report }) =>
        report === "connected"
          ? { ...$.model, state: "connected" }
          : // A refusal ends the connection as well, and says more.
            { access: null, state: $.model.state === "refused" ? "refused" : report, presses: 0 },
      Pressed: ($) => ({ ...$.model, presses: $.model.presses + 1 }),
      Closed: () => ({ access: null, state: "closed", presses: 0 }),
    },
    view: (h, { access, presses, state }) => {
      const { texts, words } = h.reads;
      const { console: own, parts } = texts.services;
      const { service } = h.props;
      const name = titleOf(words, service);
      return Page(h, {
        props: { title: parts.console, headTitle: words.messages.common.about(parts.console, name), isPrivate: true },
        view: (page) =>
          h.article.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              state:
                state === "closed"
                  ? null
                  : Status(
                      h,
                      ({ connecting: "warn", connected: "good", refused: "bad", ended: "quiet" } as const)[state],
                      own[state],
                    ),
              actions:
                access === null
                  ? [
                      OpenButton(h, {
                        props: { subject: service.id, label: own.open, look: "main" },
                        onEmit: { Done: ({ result }) => Message.Given({ access: result }) },
                      }),
                    ]
                  : [
                      Button(h, { label: own.keys, isOff: state !== "connected", onPress: Message.Pressed() }),
                      Button(h, { label: words.messages.common.close, onPress: Message.Closed() }),
                    ],
            }),
            h.p.class("faint").children(access === null ? own.once : own.leave),
            access !== null &&
              h.div
                .class("screen")
                .onMount(
                  Screen({ ...access, label: own.screen(name), presses }).pipe(
                    Mount.map((report) => Message.Reported({ report })),
                  ),
                ),
          ),
      });
    },
  })
  .pipe(Component.provide(OpenConsole.layer));
