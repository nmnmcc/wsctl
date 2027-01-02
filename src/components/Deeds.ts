/** What only the panel of a service does with it, on the pages of both sides: what comes of that, and what is chosen for it. */
import { Array, Effect, Schema } from "effect";
import { Command, Component, Query, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ServiceId } from "#domain/Ids";
import { Deed, DeedChoice, DeedDone, DeedOrder, ModuleName } from "#domain/Modules";
import type { Need } from "#domain/Permission";

import { changing, known } from "./Everything.ts";
import { Failure } from "./Failure.ts";
import * as Fields from "./Fields.ts";
import * as Form from "./Form.ts";
import { Close } from "./Front.ts";
import { Loaded } from "./Loaded.ts";
import { Called, Once, telling } from "./Once.ts";
import { Notice } from "./Show.ts";
import { Finish, Outcome, Submit } from "./Submission.ts";
import { Words } from "./Words.ts";

/** What the address of the page of a service has as long as such a form is open. */
export const inFront = "deed";

const Target = Schema.Struct({ id: ServiceId, deed: ModuleName });
const Order = Schema.Struct({ ...Target.fields, order: DeedOrder });
const Subject = Schema.Struct({ ...Target.fields, called: Called });

/** Each side asks its own part of the API. */
export class GetDeedChoices extends Query.Service<GetDeedChoices>()("GetDeedChoices", {
  ...known,
  args: Target,
  success: Schema.Array(DeedChoice),
  error: Failure,
  // The panel is asked, for which no page waits.
  server: false,
}) {}

export class DoDeed extends Command.Service<DoDeed>()("DoDeed", {
  ...changing,
  args: { ...Order.fields, called: Called },
  success: DeedDone,
  error: Failure,
}) {}

/** How a side has it done. What comes of it is told whatever has become of the page by then. */
export const doneBy = <R>(
  side: Effect.Effect<(order: typeof Order.Type) => Effect.Effect<DeedDone, Failure>, never, R>,
) =>
  DoDeed.toLayer(
    Effect.gen(function* () {
      const once = yield* Once;
      const ask = yield* side;
      return ({ called, ...order }) => telling(once, called)(ask(order));
    }),
  );

const Message = UiSchema.TaggedEnum({ Sent: {} });

export const deedForm = (needs?: Need) => {
  const Sheet = Form.about("DeedSheet", Subject, {
    input: DeedOrder,
    command: DoDeed,
    needs,
    args: (order, subject) => ({ ...subject, order }),
  });
  return Html.component({
    name: "DeedForm",
    props: Schema.Struct({
      id: ServiceId,
      deed: Deed,
      /** Where the page is without this in front of it. */
      back: Schema.String,
    }),
    model: Schema.Null,
    message: Message,
    reads: { words: Words },
    queries: {
      choices: {
        query: GetDeedChoices,
        args: ({ props: { deed, id } }) => (deed.choice === null ? undefined : { id, deed: deed.name }),
      },
    },
  })
    .make({
      init: () => null,
      update: { Sent: ($) => $.run(Close.make({ name: inFront }).pipe(Command.asNoop)) },
      view: (h) => {
        const { words } = h.reads;
        const { messages, translate } = words;
        const { back, deed, id } = h.props;
        const { choice, hint, secret } = deed;
        const label = translate(deed.label);
        const sheet = (offered: ReadonlyArray<DeedChoice>) =>
          Sheet(h, {
            props: {
              subject: {
                id,
                deed: deed.name,
                called: { title: label, label: translate(secret ?? deed.label), form: inFront },
              },
              initial: { choice: offered.length === 1 ? (offered[0]?.id ?? null) : null },
              success: messages.common.carriedOut(label),
            },
            onEmit: { Sent: () => Message.Sent() },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              const isReady = choice === null || form.whole.value.choice !== null;
              return fields.form(
                hint !== null && h.p(translate(hint)),
                choice !== null &&
                  (Array.isReadonlyArrayEmpty(offered)
                    ? Notice(h, "info", messages.machine.nothingToChoose)
                    : fields.optionalSelect(fields.cell("choice"), {
                        label: translate(choice),
                        options: Array.map(offered, ({ id: value, name }) => ({ value, label: name })),
                      })),
                Outcome(h, words, form.submission),
                Finish(h, words, back, Submit(h, label, form.submission, "main", !isReady)),
              );
            },
          });
        return choice === null ? sheet([]) : Loaded(h, words, h.queries.choices, sheet);
      },
    })
    .pipe(Component.provide(Close.layer));
};
