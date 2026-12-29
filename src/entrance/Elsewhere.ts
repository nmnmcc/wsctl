/** Signing in at another service, on both sides: the buttons that lead there, and what has come of it once somebody is back. */
import { Array, Redacted, Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button, LinkButton } from "#components/Button";
import { known } from "#components/Everything";
import { Failure } from "#components/Failure";
import { Leave } from "#components/Leave";
import { shared } from "#components/SharedClient";
import { Notice } from "#components/Show";
import { failed, idle, Outcome, pending, Submission } from "#components/Submission";
import { Words } from "#components/Words";
import { Realm } from "#domain/Access";
import { type OtherSignIn, ReturnAnswer } from "#domain/Identities";
import { Line, Slug } from "#domain/Text";

const group = "elsewhere";
// The browser goes to the service, or on to another page.
const leaving = { ...shared, group, invalidates: () => [] } as const;

class SetOut extends UiHttpApi.CommandService<SetOut>()("entrance/SetOut", { ...leaving, endpoint: "setOut" }) {}
class SetOutToConfirm extends UiHttpApi.CommandService<SetOutToConfirm>()("entrance/SetOutToConfirm", {
  ...leaving,
  endpoint: "setOutToConfirm",
}) {}
class Arrive extends UiHttpApi.CommandService<Arrive>()("entrance/Arrive", { ...leaving, endpoint: "arrive" }) {}

/** What a service has told of whoever has come back from it with an account there that nobody has connected yet. */
export class GetNewcomer extends UiHttpApi.QueryService<GetNewcomer>()("entrance/GetNewcomer", {
  ...shared,
  ...known,
  group,
  endpoint: "newcomer",
}) {}

/** The services with which somebody who is new can make an account. */
export const forNewcomers = (services: ReadonlyArray<OtherSignIn>) =>
  Array.filter(services, ({ registers }) => registers);

const Going = { Away: { url: Schema.String }, Failed: { failure: Failure } };

const Choice = UiSchema.TaggedEnum({ Chosen: { slug: Slug }, ...Going });

/** The buttons with which somebody signs in at another service, or makes an account with it. Only for where there is one. */
export const Elsewhere = Html.component({
  name: "Elsewhere",
  props: Schema.Struct({
    realm: Realm,
    /** Where whoever comes back goes on. */
    next: Schema.String,
    services: Schema.Array(Schema.Struct({ slug: Slug, name: Line })),
    /** Whether it is what most people press here. */
    isMain: Schema.optionalKey(Schema.Boolean),
  }),
  model: Submission,
  message: Choice,
  reads: { words: Words },
})
  .make({
    init: () => idle,
    update: ($, message) =>
      Choice.match(message, {
        Chosen: ({ slug }) =>
          $.model._tag === "Pending"
            ? $.model
            : $.set(pending).run(
                SetOut.make({ params: { realm: $.props.realm, slug }, payload: { next: $.props.next } }).pipe(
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
      const { isMain = false, services } = h.props;
      return h.div.class("stack").children(
        h.div.class("even").children(
          ...Array.map(services, ({ name, slug }, place) =>
            Button(h, {
              label: name,
              look: isMain && place === 0 ? "main" : "side",
              isBusy: submission._tag === "Pending",
              onPress: Choice.Chosen({ slug }),
            }).key(slug),
          ),
        ),
        Outcome(h, h.reads.words, submission),
      );
    },
  })
  .pipe(Component.provide(SetOut.layer));

/** What stands in the address when the browser is back from a service, or is on the way to it to show who somebody is. */
export const isUnderWay = (search: {
  readonly code?: string | undefined;
  readonly error?: string | undefined;
  readonly do?: string | undefined;
}): boolean => search.code !== undefined || search.error !== undefined || search.do === "confirm";

const Message = UiSchema.TaggedEnum({ ...Going, Answered: { answer: Schema.toType(ReturnAnswer) } });

const Events = UiSchema.TaggedEnum({
  /** They are signed in, or have gone back. The page there is loaded anew, and knows who they are. */
  Left: { to: Schema.String },
  /** Their second step comes next. */
  Asked: { next: Schema.String },
  /** Nobody has connected that account yet. */
  Unknown: { next: Schema.String, registers: Schema.Boolean },
});

const failing = (failure: Failure) => Message.Failed({ failure });

/** Takes what the service sent back with the browser, or sends somebody there who shows again that it is them. */
export const Returned = Html.component({
  name: "Returned",
  props: Schema.Struct({
    realm: Realm,
    slug: Slug,
    code: Schema.optionalKey(Schema.String),
    state: Schema.optionalKey(Schema.String),
    error: Schema.optionalKey(Schema.String),
    /** Where whoever did not get in begins again. */
    again: Schema.String,
  }),
  model: Schema.Struct({ progress: Submission, isConfirmed: Schema.Boolean }),
  message: Message,
  events: Events,
  reads: { words: Words },
})
  .make({
    init: ($) => {
      const { code, error, realm, slug, state } = $.props;
      const params = { realm, slug };
      const begin = $.set({ progress: pending, isConfirmed: false });
      if (code !== undefined || error === "access_denied") {
        const payload = { code: code === undefined ? null : Redacted.make(code), state: state ?? "" };
        return begin.run(
          Arrive.make({ params, payload }).pipe(
            Command.match({ onSuccess: (answer) => Message.Answered({ answer }), onFailure: failing }),
          ),
        );
      }
      return error === undefined
        ? begin.run(
            SetOutToConfirm.make({ params }).pipe(
              Command.match({ onSuccess: ({ url }) => Message.Away({ url }), onFailure: failing }),
            ),
          )
        : { progress: idle, isConfirmed: false };
    },
    update: ($, message) =>
      Message.match(message, {
        Away: ({ url }) => $.run(Leave.make({ to: url }).pipe(Command.asNoop)),
        Failed: ({ failure }) => ({ ...$.model, progress: failed(failure) }),
        Answered: ({ answer }) =>
          ReturnAnswer.match(answer, {
            Entered: ({ next }) => $.emit(Events.Left({ to: next })),
            Declined: ({ next }) => $.emit(Events.Left({ to: next })),
            SecondStep: ({ next }) => $.emit(Events.Asked({ next })),
            Unknown: ({ next, registers }) => $.emit(Events.Unknown({ next, registers })),
            Confirmed: () => ({ progress: idle, isConfirmed: true }),
          }),
      }),
    view: (h, { isConfirmed, progress }) => {
      const { words } = h.reads;
      const { common, entrance, rule } = words.messages;
      if (isConfirmed) return h.p.attr("role", "status").children(entrance.elsewhere.confirmed);
      if (progress._tag === "Pending") return h.p.attr("role", "status").children(entrance.elsewhere.working);
      return h.div.class("stack").children(
        // What the service says went wrong stands in the address, where anybody can write anything.
        progress._tag === "Failed" ? Outcome(h, words, progress) : Notice(h, "bad", rule.elsewhere_failed),
        LinkButton(h, { label: common.signIn, look: "main", href: h.props.again }),
      );
    },
  })
  .pipe(Component.provide([Arrive.layer, SetOutToConfirm.layer]));
