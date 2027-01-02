/** A button that tests a connection, and says what the test has shown. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import * as Action from "#components/Action";
import { Look } from "#components/Button";
import { told } from "#components/Toasts";
import { Words } from "#components/Words";
import { Connection, ConnectionTrial } from "#domain/Connections";
import { answerText } from "#localization/Refusals";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class TestConnection extends UiHttpApi.CommandService<TestConnection>()("staff/TestConnection", {
  ...commands,
  group: "connections",
  endpoint: "test",
}) {}

const Button = Action.make("TestConnection", Connection, { command: TestConnection, args: (payload) => ({ payload }) });

const Message = UiSchema.TaggedEnum({ Tested: { trial: ConnectionTrial } });

export const ConnectionTest = Html.component({
  name: "ConnectionTest",
  props: Schema.Struct({
    connection: Connection,
    /** What the connection is called. */
    name: Schema.String,
    look: Look,
  }),
  model: Schema.Null,
  message: Message,
  reads: { texts: Texts, words: Words },
})
  .make({
    init: () => null,
    update: {
      Tested: ($, { trial }) => {
        const { name } = $.props;
        const own = $.reads.texts.connections;
        const text = ConnectionTrial.match(trial, {
          Works: () => own.works(name),
          Untried: () => own.untried(name),
          Fails: ({ detail }) => Array.join([own.fails(name), answerText($.reads.words.messages, detail)], "\n"),
        });
        return $.set(null).send(ToastProvider, told(text));
      },
    },
    view: (h) => {
      const { connection, look, name } = h.props;
      return Button(h, {
        props: { subject: connection, label: h.reads.texts.connections.test, look, object: name },
        onEmit: { Done: ({ result }) => Message.Tested({ trial: result }) },
      });
    },
  })
  .pipe(Component.provide(TestConnection.layer));
