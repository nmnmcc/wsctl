/** Whether the browser itself shows notices about the network, also when no page is open. */
import { Array, Effect, Equal, Option, Schema } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Check } from "#components/Control";
import { explain, Failure } from "#components/Failure";
import { Words } from "#components/Words";
import { Refused } from "#domain/Errors";
import { BrowserChoice, PushAddress } from "#domain/Pushes";

import { CustomerClient } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

const notAllowed = new Refused({ rule: "notices_not_allowed" });
const asking = <A>(ask: () => Promise<A>) => Effect.tryPromise({ try: ask, catch: () => notAllowed });

/** What a browser hands over, if it is all there. */
const addressOf = (subscription: PushSubscription | null): Option.Option<PushAddress> =>
  Option.map(
    Option.all({
      endpoint: Option.fromNullishOr(subscription?.endpoint),
      publicKey: Option.fromNullishOr(subscription?.getKey("p256dh")),
      secret: Option.fromNullishOr(subscription?.getKey("auth")),
    }),
    ({ endpoint, publicKey, secret }) => ({
      endpoint,
      publicKey: new Uint8Array(publicKey),
      secret: new Uint8Array(secret),
    }),
  );

/** Whether a browser can show any: some never do, and that of an iPhone only for what is on its home screen. */
const isAble = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const Standing = Schema.Struct({
  state: Schema.Literals(["unable", "barred", "able"]),
  /** Where it takes notices from here already, for whichever account. */
  address: Schema.NullOr(PushAddress),
});

/** What the browser says before anybody is asked. */
class LookForNotices extends Command.Service<LookForNotices>()("customer/LookForNotices", {
  args: { worker: Schema.String },
  success: Standing,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(
      Effect.fnUntraced(function* ({ worker }: { readonly worker: string }) {
        if (!isAble()) return { state: "unable", address: null } as const;
        if (Notification.permission === "denied") return { state: "barred", address: null } as const;
        const subscription = yield* asking(() => navigator.serviceWorker.getRegistration(worker)).pipe(
          Effect.flatMap((registration) =>
            registration === undefined
              ? Effect.succeed(null)
              : asking(() => registration.pushManager.getSubscription()),
          ),
          Effect.orElseSucceed(() => null),
        );
        return { state: "able", address: Option.getOrNull(addressOf(subscription)) } as const;
      }),
    ),
  );
}

/** Has the script run that shows the notices. The browser agrees to them only once it does. */
const running = Effect.fnUntraced(function* (worker: string) {
  const registration = yield* asking(() => navigator.serviceWorker.register(worker));
  const { active, installing, waiting } = registration;
  const next = installing ?? waiting;
  if (active === null && next !== null) {
    yield* Effect.callback<void>((resume) => {
      const look = () => {
        if (next.state === "activated" || next.state === "redundant") resume(Effect.void);
      };
      next.addEventListener("statechange", look);
      look();
      return Effect.sync(() => next.removeEventListener("statechange", look));
    });
  }
  return registration;
});

const isOf = (key: Uint8Array, { options }: PushSubscription) =>
  options.applicationServerKey !== null && Equal.equals(new Uint8Array(options.applicationServerKey), key);

/** Has the browser ask whoever is there, and agree to notices from here. */
class AgreeToNotices extends Command.Service<AgreeToNotices>()("customer/AgreeToNotices", {
  args: { worker: Schema.String },
  success: PushAddress,
  error: Failure,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { following } = yield* CustomerClient;
      return ({ worker }) =>
        Effect.gen(function* () {
          if ((yield* asking(() => Notification.requestPermission())) !== "granted") return yield* notAllowed;
          const { key } = yield* following.pushKey();
          const { pushManager } = yield* running(worker);
          const before = yield* asking(() => pushManager.getSubscription());
          if (before !== null && !isOf(key, before)) yield* asking(() => before.unsubscribe());
          const subscription = yield* asking(() =>
            pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(key) }),
          );
          return yield* Effect.mapError(Effect.fromOption(addressOf(subscription)), () => notAllowed);
        }).pipe(
          Effect.timeoutOrElse({ duration: "1 minute", orElse: () => Effect.fail(notAllowed) }),
          HttpApiClientError.wrap,
        );
    }),
  );
}

const Message = UiSchema.TaggedEnum({
  Looked: { standing: Standing },
  Toggled: { isReader: Schema.Boolean },
  Agreed: { address: PushAddress },
  Failed: { failure: Failure },
});

const Events = UiSchema.TaggedEnum({ Chosen: { browser: BrowserChoice } });

export const BrowserNotices = Html.component({
  name: "BrowserNotices",
  props: Schema.Struct({
    /** What runs in the browser when a notice arrives. */
    worker: Schema.String,
    /** What was chosen on the page and is not sent yet. */
    choice: Schema.NullOr(BrowserChoice),
    /** Where the browsers of the reader take notices for the account. */
    browsers: Schema.Array(Schema.String),
  }),
  model: Schema.Struct({
    standing: Schema.NullOr(Standing),
    isAsking: Schema.Boolean,
    failure: Schema.NullOr(Failure),
  }),
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: ($) =>
      $.set({ standing: null, isAsking: false, failure: null }).run(
        LookForNotices.make({ worker: $.props.worker }).pipe(Command.map((standing) => Message.Looked({ standing }))),
      ),
    update: {
      Looked: ($, { standing }) => ({ ...$.model, standing }),
      Toggled: ($, { isReader }) => {
        if (isReader) {
          return $.set({ ...$.model, isAsking: true, failure: null }).run(
            AgreeToNotices.make({ worker: $.props.worker }).pipe(
              Command.match({
                onSuccess: (address) => Message.Agreed({ address }),
                onFailure: (failure) => Message.Failed({ failure }),
              }),
            ),
          );
        }
        const address = $.model.standing?.address ?? null;
        return address === null ? $.model : $.emit(Events.Chosen({ browser: { ...address, isReader: false } }));
      },
      Agreed: ($, { address }) =>
        $.set({ isAsking: false, failure: null, standing: { state: "able", address } }).emit(
          Events.Chosen({ browser: { ...address, isReader: true } }),
        ),
      Failed: ($, { failure }) => ({ ...$.model, isAsking: false, failure }),
    },
    view: (h, { failure, isAsking, standing }) => {
      const { texts, words } = h.reads;
      const { follow: own } = texts.content.status;
      const { browsers, choice } = h.props;
      if (standing === null || standing.state === "unable") return h.div();
      const { address, state } = standing;
      const isReader = choice?.isReader ?? (address !== null && Array.contains(browsers, address.endpoint));
      return h.div.children(
        Check(h, {
          label: own.browser,
          about: state === "barred" ? own.barred : undefined,
          isChecked: isAsking || isReader,
          isOff: isAsking || state === "barred",
          onToggle: (next) => Message.Toggled({ isReader: next }),
        }),
        failure !== null && h.p.class("late small").attr("role", "alert").children(explain(failure, words)),
      );
    },
  })
  .pipe(Component.provide([LookForNotices.layer, AgreeToNotices.layer]));
