/** The second step on the pages of a service that a plugin brings, for both sides: the way there, and what comes of it. */
import { Array, Effect, Record, Schema } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button, LinkButton } from "#components/Button";
import { Failure } from "#components/Failure";
import { Leave } from "#components/Leave";
import { shared, SharedClient } from "#components/SharedClient";
import { Notice } from "#components/Show";
import { failed, idle, Outcome, pending, Submission } from "#components/Submission";
import { Words } from "#components/Words";
import { Realm } from "#domain/Access";
import { ModuleName } from "#domain/Modules";
import { RecoveryCodes } from "#domain/Password";
import { StepReturn } from "#domain/SecondSteps";
import { moduleName } from "#localization/Cells";

import { FreshCodes } from "./FreshCodes.ts";

/** Goes to the pages of a service, and comes back to the page of now. */
class Visit extends Command.Service<Visit>()("entrance/VisitService", {
  args: { realm: Realm, service: ModuleName },
  success: Schema.Struct({ url: Schema.String }),
  error: Failure,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { secondSteps } = yield* SharedClient;
      return (params) =>
        Effect.suspend(() =>
          secondSteps.setOutToEnter({
            params,
            payload: { next: `${window.location.pathname}${window.location.search}` },
          }),
        ).pipe(HttpApiClientError.wrap);
    }),
  );
}

const Going = { Away: { url: Schema.String }, Failed: { failure: Failure } };

const Choice = UiSchema.TaggedEnum({ Chosen: {}, ...Going });

/** Leads to a service at which somebody shows the second step who signs in. */
export const VisitButton = Html.component({
  name: "VisitButton",
  props: Schema.Struct({
    realm: Realm,
    service: ModuleName,
    /** Whether it is what most people press here. */
    isMain: Schema.Boolean,
  }),
  model: Submission,
  message: Choice,
  reads: { words: Words },
})
  .make({
    init: () => idle,
    update: ($, message) =>
      Choice.match(message, {
        Chosen: () =>
          $.model._tag === "Pending"
            ? $.model
            : $.set(pending).run(
                Visit.make({ realm: $.props.realm, service: $.props.service }).pipe(
                  Command.match({
                    onSuccess: ({ url }) => Choice.Away({ url }),
                    onFailure: (failure) => Choice.Failed({ failure }),
                  }),
                ),
              ),
        Away: ({ url }) => $.run(Leave.make({ to: url }).pipe(Command.asNoop)),
        Failed: ({ failure }) => failed(failure),
      }),
    view: (h, submission) => {
      const { words } = h.reads;
      const { isMain, service } = h.props;
      return h.div.class("action").children(
        Button(h, {
          label: words.messages.entrance.second.at(moduleName(service, words.naming)),
          icon: "external",
          look: isMain ? "main" : "side",
          isBusy: submission._tag === "Pending",
          onPress: Choice.Chosen(),
        }),
        Outcome(h, words, submission),
      );
    },
  })
  .pipe(Component.provide(Visit.layer));

class SetOutToConfirm extends UiHttpApi.CommandService<SetOutToConfirm>()("entrance/SetOutToConfirmAtService", {
  ...shared,
  group: "secondSteps",
  endpoint: "setOutToConfirm",
  // The browser goes to the service.
  invalidates: () => [],
}) {}

/** Tells the server what the service has written into the address. */
class Arrive extends Command.Service<Arrive>()("entrance/ArriveFromService", {
  args: { realm: Realm },
  success: Schema.toType(StepReturn),
  error: Failure,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { secondSteps } = yield* SharedClient;
      return ({ realm }) =>
        Effect.suspend(() =>
          secondSteps.arrive({
            params: { realm },
            payload: Record.fromEntries(new URLSearchParams(window.location.search)),
          }),
        ).pipe(HttpApiClientError.wrap);
    }),
  );
}

const Message = UiSchema.TaggedEnum({ ...Going, Answered: { answer: Schema.toType(StepReturn) }, Kept: {} });
const onFailure = (failure: Failure) => Message.Failed({ failure });
const Events = UiSchema.TaggedEnum({
  /** They are signed in, or have set it up. The page there is loaded anew. */
  Left: { to: Schema.String },
});

/** Takes what a service sent back with the browser, or sends somebody there who shows again that it is them. */
export const BackFromService = Html.component({
  name: "BackFromService",
  props: Schema.Struct({
    realm: Realm,
    service: ModuleName,
    isConfirming: Schema.Boolean,
    /** Which visit they come back from, as the service says. */
    state: Schema.optional(Schema.String),
    /** Where whoever did not get in begins again. */
    again: Schema.String,
    /** Whose recovery codes they are that come with the first second step, and where. */
    email: Schema.String,
    company: Schema.String,
  }),
  model: Schema.Struct({
    progress: Submission,
    isConfirmed: Schema.Boolean,
    /** Where they go on once they have kept their recovery codes. */
    next: Schema.NullOr(Schema.String),
    codes: RecoveryCodes,
  }),
  message: Message,
  events: Events,
  // The codes are secrets, so that the browser does not remember them.
  restore: false,
  reads: { words: Words },
})
  .make({
    init: ($) => {
      const { again, isConfirming, realm, service, state } = $.props;
      const nothing = { progress: idle, isConfirmed: false, next: null, codes: [] };
      const begin = $.set({ ...nothing, progress: pending });
      if (isConfirming) {
        return begin.run(
          SetOutToConfirm.make({ params: { realm, service }, payload: { next: again } }).pipe(
            Command.match({ onSuccess: ({ url }) => Message.Away({ url }), onFailure }),
          ),
        );
      }
      // Whoever opens the page by themselves comes from no visit, so there is nothing to ask about.
      return state === undefined
        ? nothing
        : begin.run(
            Arrive.make({ realm }).pipe(
              Command.match({ onSuccess: (answer) => Message.Answered({ answer }), onFailure }),
            ),
          );
    },
    update: ($, message) =>
      Message.match(message, {
        Away: ({ url }) => $.run(Leave.make({ to: url }).pipe(Command.asNoop)),
        Failed: ({ failure }) => ({ ...$.model, progress: failed(failure) }),
        Answered: ({ answer }) =>
          StepReturn.match(answer, {
            Entered: ({ next }) => $.emit(Events.Left({ to: next })),
            Confirmed: () => ({ ...$.model, progress: idle, isConfirmed: true }),
            Added: ({ codes, next }) =>
              Array.isReadonlyArrayEmpty(codes)
                ? $.emit(Events.Left({ to: next }))
                : { ...$.model, progress: idle, next, codes },
          }),
        Kept: () => ($.model.next === null ? $.model : $.emit(Events.Left({ to: $.model.next }))),
      }),
    view: (h, { codes, isConfirmed, next, progress }) => {
      const { words } = h.reads;
      const { common, entrance, rule } = words.messages;
      const { again, company, email } = h.props;
      if (isConfirmed) return h.p.attr("role", "status").children(entrance.elsewhere.confirmed);
      if (next !== null) {
        return h.div.class("stack").children(
          h.h2(entrance.security.codes.title),
          FreshCodes(h, {
            props: { codes, company, email, instead: null, isBusy: false },
            onEmit: { Kept: () => Message.Kept() },
          }),
        );
      }
      if (progress._tag === "Pending") return h.p.attr("role", "status").children(entrance.second.returning);
      return h.div
        .class("stack")
        .children(
          progress._tag === "Failed" ? Outcome(h, words, progress) : Notice(h, "bad", rule.sign_in_expired),
          LinkButton(h, { label: common.back, look: "main", href: again }),
        );
    },
  })
  .pipe(Component.provide([Arrive.layer, SetOutToConfirm.layer]));
