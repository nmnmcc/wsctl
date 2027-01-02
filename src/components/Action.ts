/** A button that does one thing at the server. What cannot be taken back is asked for once more before. */
import { Predicate, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import type { Need } from "#domain/Permission";

import { Button, IconButton, Look, SwitchButton } from "./Button.ts";
import { Doubt, Doubting } from "./Doubt.ts";
import { Failure } from "./Failure.ts";
import type { Sender } from "./Form.ts";
import { GoingOn, goneTo } from "./GoingOn.ts";
import { IconName } from "./Icon.ts";
import { Page } from "./Page.ts";
import { pursued, Purpose, reached, turned } from "./Purpose.ts";
import { Rights } from "./Rights.ts";
import { done, failed, idle, Outcome, pending, Submission } from "./Submission.ts";
import { told } from "./Toasts.ts";
import { Words } from "./Words.ts";

/** Whether it takes away what it is about, or stands in the line of that, and so goes with it. */
const isPassing = (look: Look | undefined): boolean => look === "bad" || look === "text";

export const make = <Subject, SubjectCode, Args, Sent, R>(
  name: string,
  subject: Schema.Codec<Subject, SubjectCode>,
  {
    args,
    backTo,
    command,
    needs,
  }: {
    readonly command: Sender<Args, Sent, R>;
    readonly args: (subject: Subject) => Args;
    /** What it needs, if that is not what is usual on the page. Who may not do it does not see the button. */
    readonly needs?: Need | undefined;
    /**
     * Where to go on once the subject is gone, if the page is about it: the list of such things, or what has taken its
     * place.
     */
    readonly backTo?: (subject: Subject, result: Sent) => string;
  },
) => {
  const Message = UiSchema.TaggedEnum({
    Opened: {},
    Closed: {},
    Pressed: {},
    Done: { result: command.success },
    Failed: { failure: Failure },
  });
  const Events = UiSchema.TaggedEnum({ Done: { result: command.success } });

  return Html.component({
    name,
    props: Schema.Struct({
      subject,
      label: Schema.String,
      look: Schema.optionalKey(Look),
      icon: Schema.optionalKey(IconName),
      /** In a row that says what it is about, its icon is enough, and its label is only heard. */
      isBare: Schema.optionalKey(Schema.Boolean),
      /** It switches something that is on or off now. Its label says what that is. */
      isOn: Schema.optionalKey(Schema.Boolean),
      /** Nothing can be done with it now. */
      isOff: Schema.optionalKey(Schema.Boolean),
      doubt: Schema.optionalKey(Doubt),
      /** What or whom it is about, where others on the page are called the same, or no question says it. It is heard, and named to
       *  whoever has to show again who they are. */
      object: Schema.optionalKey(Schema.String),
      /**
       * What is told once it was done. Without it, that is said in the words of the button: to all where the button goes away
       * with what it was about, and elsewhere only to those who do not see what has become of the page.
       */
      success: Schema.optionalKey(Schema.String),
    }),
    model: Schema.Struct({ isOpen: Schema.Boolean, submission: Submission }),
    message: Message,
    events: Events,
    reads: { words: Words, rights: Rights, page: { provider: Page, optional: true } },
  }).make({
    init: () => ({ isOpen: false, submission: idle }),
    update: ($, message) => {
      const { doubt, isOn, label, look, object, subject: whom, success } = $.props;
      const { page = null, words } = $.reads;
      const { common } = words.messages;
      // What says neither in a question nor by itself what it is about is about its page.
      const about = object ?? (doubt === undefined ? page : null);
      const deed = doubt?.question ?? (isOn === undefined ? label : turned(words, label, !isOn));
      return Message.match(message, {
        Opened: () => ({ isOpen: true, submission: idle }),
        Closed: () => ({ ...$.model, isOpen: false }),
        Pressed: () => {
          if ($.model.submission._tag === "Pending") return $.model;
          return $.set({ isOpen: false, submission: pending })
            .send(Purpose, pursued(deed, about))
            .run(
              command.make(args(whom)).pipe(
                Command.match({
                  onSuccess: (result) => Message.Done({ result }),
                  onFailure: (failure) => Message.Failed({ failure }),
                }),
              ),
            );
        },
        Done: ({ result }) => {
          const next = $.set({ isOpen: false, submission: done }).emit(Events.Done({ result }));
          const said =
            success !== undefined || isPassing(look)
              ? next.send(ToastProvider, told(success ?? common.carriedOut(deed)))
              : next.send(Purpose, reached(deed));
          return backTo === undefined ? said : said.send(GoingOn, goneTo(backTo(whom, result)));
        },
        Failed: ({ failure }) => ({ isOpen: false, submission: failed(failure) }),
      });
    },
    view: (h, { isOpen, submission }) => {
      const { doubt, icon, isBare = false, isOff = false, isOn, label, look = "side", object } = h.props;
      const { rights, words } = h.reads;
      if (!rights.may(needs)) return h.span.attr("hidden", "");
      const press = {
        label,
        isBusy: submission._tag === "Pending",
        isOff: isOff || rights.looksOnly,
        onPress: Predicate.isUndefined(doubt) ? Message.Pressed() : Message.Opened(),
      };
      const trigger =
        isOn !== undefined
          ? SwitchButton(h, { ...press, isOn })
          : isBare && icon !== undefined
            ? IconButton(h, { ...press, icon, isBare })
            : Button(h, { ...press, look, icon });
      return h.div.class("action").children(
        object === undefined ? trigger : trigger.attr("aria-label", words.messages.common.about(label, object)),
        Outcome(h, words, submission),
        Predicate.isNotUndefined(doubt) &&
          Doubting(h, words, {
            doubt,
            isOpen,
            // Within a line of a list, a button does not say so itself.
            isBad: isPassing(look) && doubt.isHarmless !== true,
            // A switch has the name of what it switches, which does not say what the button does.
            label: isOn === undefined ? label : words.messages.common.turning[isOn ? "off" : "on"],
            onClosed: Message.Closed(),
            onConfirmed: Message.Pressed(),
          }),
      );
    },
  });
};
