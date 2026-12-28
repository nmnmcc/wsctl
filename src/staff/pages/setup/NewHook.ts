import { Option, Schema, Struct } from "effect";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Words } from "#components/Words";
import { HookChoices, HookTrial, MadeHook } from "#domain/Hooks";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import {
  AddForm,
  AddHook,
  blank,
  DestinationInputs,
  GetHookChoices,
  HookInputs,
  TryButton,
  TryDestination,
} from "./HookForm.ts";
import { FreshSecret } from "./SecretParts.ts";

const { Hook: address } = Router.navigable(StaffRoute);

const readTrial = Schema.decodeUnknownOption(HookTrial);

const Message = UiSchema.TaggedEnum({ Added: { made: MadeHook } });

/**
 * The form, and then the secret of the new hook. It is no part of the page itself: the browser makes whatever holds a
 * secret anew, and a page that did would be empty for a moment after it had arrived.
 */
const Adding = Html.component({
  name: "Adding",
  props: Schema.Struct({ choices: HookChoices }),
  model: Schema.Struct({ made: Schema.NullOr(MadeHook) }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => ({ made: null }),
    update: {
      // There it can be tested.
      Added: ($, { made }) =>
        made.secret === null ? $.run(address.push({ params: { id: made.id } }).pipe(Command.asNoop)) : { made },
    },
    view: (h, { made }) => {
      const { texts, visit, words } = h.reads;
      const { connections, hooks: own } = texts;
      const { choices } = h.props;
      return made !== null && made.secret !== null
        ? h.div.class("card").children(
            FreshSecret(h, texts, {
              name: connections.shared.signing,
              secret: made.secret,
              next: h.div(
                LinkButton(h, { label: own.onward, href: StaffRoute.Hook.href({ params: { id: made.id } }) }),
              ),
            }),
          )
        : AddForm(h, {
            props: { subject: null, initial: blank(words.house) },
            onEmit: { Sent: ({ result }) => Message.Added({ made: result }) },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              const destination = fields.cell("destination");
              const { set, value } = form.whole;
              const wanted = Option.getOrNull(readTrial(Struct.pick(value, ["destination", "language"])));
              return fields.form(
                ...DestinationInputs(fields, texts, destination),
                ...HookInputs(
                  h,
                  words,
                  texts,
                  fields,
                  { ...form.whole, set: (hook) => set({ ...value, ...hook }) },
                  { channel: destination.value._tag, choices, may: visit.may },
                ),
                fields.finish(
                  words.messages.common.save,
                  StaffRoute.NewConnection.href(),
                  undefined,
                  wanted !== null && TryButton(h, { props: { subject: wanted, label: own.test, success: own.tested } }),
                ),
              );
            },
          });
    },
  })
  .pipe(Component.provide([AddHook.layer, TryDestination.layer]));

export const NewHook = Html.component({
  name: "NewHook",
  props: Schema.Struct({ route: StaffRoute.subset(["NewHook"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { choices: { query: GetHookChoices, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      return Page(h, {
        props: { title: texts.titles.NewHook },
        view: (page) =>
          h.section.class("stack").children(
            page.title(h.h1),
            Loaded(h, words, h.queries.choices, (choices) => Adding(h, { props: { choices } })),
          ),
      });
    },
  })
  .pipe(Component.provide(GetHookChoices.layer));
