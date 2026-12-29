/**
 * A form of a payment provider on the page, into which people type what only
 * the provider may know, such as the number of a card. It is the provider's
 * own: what is typed into it goes to the provider and never to wsctl. Once it
 * is done, the provider sends the browser to wsctl, which asks the provider
 * what came of it.
 */
import type { Appearance, StripeElements, StripeError } from "@stripe/stripe-js";
import { Context, Effect, Queue, Ref, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Element, ProviderFields, type StripeLocale } from "#domain/Payments";

import { Button } from "./Button.ts";
import { FormRefused } from "./Failure.ts";
import { loadScript } from "./Script.ts";
import { Words } from "./Words.ts";

/** What the form tells the page. */
const Report = Schema.TaggedUnion({
  Ready: {},
  /** What the provider says went wrong, in the language of the form. */
  Refused: { message: Schema.String },
  /** The provider could not be reached. */
  Unavailable: {},
});
type Report = typeof Report.Type;

const ready: Report = { _tag: "Ready" };
const unavailable: Report = { _tag: "Unavailable" };
const refused = ({ message }: StripeError): Report => ({ _tag: "Refused", message: message ?? "" });

/**
 * The form in the colours and the font of the page. Stripe takes colours as
 * values, so each token is drawn once to read what it is.
 */
const appearanceOf = (node: HTMLElement): Appearance => {
  const probe = node.ownerDocument.createElement("span");
  node.append(probe);
  const drawn = (color: string) => {
    probe.style.color = color;
    return getComputedStyle(probe).color;
  };
  const white = "rgb(255, 255, 255)";
  const isDark = drawn(`light-dark(rgb(0, 0, 0), ${white})`) === white;
  const variables = {
    colorPrimary: drawn("var(--main)"),
    colorBackground: drawn("var(--next)"),
    colorText: drawn("var(--ink)"),
    colorDanger: drawn("var(--bad-strong)"),
    fontFamily: getComputedStyle(node).fontFamily,
  };
  probe.remove();
  return { theme: isDark ? "night" : "stripe", variables };
};

/**
 * Stripe's script is loaded from Stripe, as only that one may see what is typed. The address has the version for which
 * the types of `@stripe/stripe-js` are made, and changes with them.
 */
export const stripeScript = "https://js.stripe.com/endive/stripe.js";

/** Stripe's script with the key of the operator, or nothing if it is not to be had. */
const stripeOf = Effect.fnUntraced(function* (publishableKey: string, locale: StripeLocale) {
  // Another form may have loaded it before.
  if (window.Stripe === undefined) yield* loadScript(stripeScript);
  return window.Stripe?.(publishableKey, { locale });
});

/** Draws the form as long as its place is there, and tells how that goes. */
const drawn = Effect.fnUntraced(function* (elements: StripeElements, node: HTMLElement) {
  const form = elements.create("payment");
  yield* Effect.acquireRelease(
    Effect.sync(() => form.mount(node)),
    () => Effect.sync(() => form.destroy()),
  );
  return Stream.callback<Report>((queue) =>
    Effect.sync(() => {
      form.on("ready", () => Queue.offerUnsafe(queue, ready));
      form.on("loaderror", ({ error }) => Queue.offerUnsafe(queue, refused(error)));
    }),
  );
});

/** Stripe's form, which confirms each time that the page asks for it once more. */
const StripeForm = Mount.makeStream(
  "StripeForm",
  { args: { ...Element.cases.Stripe.fields, tries: Schema.Int } },
  (node: HTMLDivElement, first, changes) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const { clientSecret, intent, locale, publishableKey, returnUrl } = first;
        const stripe = yield* stripeOf(publishableKey, locale);
        if (stripe === undefined) return Stream.make(unavailable);
        const elements = stripe.elements({ clientSecret, appearance: appearanceOf(node) });
        const loaded = yield* drawn(elements, node);
        const confirmParams = { return_url: returnUrl };
        // It only comes back if something went wrong. Otherwise Stripe has sent the browser on.
        const confirmed = changes.pipe(
          Stream.map(({ tries }) => tries),
          Stream.changes,
          Stream.filter((tries) => tries !== first.tries),
          Stream.mapEffect(() =>
            Effect.tryPromise({
              try: () =>
                intent === "payment"
                  ? stripe.confirmPayment({ elements, confirmParams })
                  : stripe.confirmSetup({ elements, confirmParams }),
              catch: () => unavailable,
            }).pipe(
              Effect.map(({ error }) => refused(error)),
              Effect.orElseSucceed(() => unavailable),
            ),
          ),
        );
        return Stream.merge(loaded, confirmed);
      }).pipe(Effect.orElseSucceed(() => Stream.make(unavailable))),
    ),
);

const State = Schema.Literals(["loading", "ready", "confirming"]);

const Message = UiSchema.TaggedEnum({ Reported: { report: Report }, Pressed: {} });

/** The form of the provider, and the button that sends it, which says what it does. */
export const ProviderForm = Html.component({
  name: "ProviderForm",
  props: Schema.Struct({ element: Element, label: Schema.String }),
  model: Schema.Struct({ state: State, tries: Schema.Int, problem: Schema.NullOr(Report) }),
  message: Message,
  reads: { words: Words },
}).make({
  init: () => ({ state: "loading", tries: 0, problem: null }),
  update: {
    Reported: ($, { report }) =>
      report._tag === "Ready" ? { ...$.model, state: "ready" } : { ...$.model, state: "ready", problem: report },
    Pressed: ($) =>
      $.model.state === "ready" ? { state: "confirming", tries: $.model.tries + 1, problem: null } : $.model,
  },
  view: (h, { problem, state, tries }) => {
    const { words } = h.reads;
    const { element, label } = h.props;
    const unreachable = words.messages.common.providerUnavailable;
    return h.div.class("stack").children(
      h.div
        .class("element")
        .attr("aria-busy", state === "loading" ? "true" : undefined)
        .onMount(StripeForm({ ...element, tries }).pipe(Mount.map((report) => Message.Reported({ report })))),
      problem !== null &&
        h.p
          .class("element-problem")
          .attr("role", "alert")
          .children(problem._tag === "Refused" && problem.message !== "" ? problem.message : unreachable),
      h.div.class("row").children(
        Button(h, {
          label,
          look: "main",
          isBusy: state !== "ready",
          onPress: Message.Pressed(),
        }).attr("aria-busy", state === "confirming" ? "true" : undefined),
      ),
    );
  },
});

/** A form that is there before there is a payment, as whoever begins the payment finds it. */
export interface Filled {
  /** Has the provider look at what was typed. It says beside each field what is wrong. */
  readonly check: Effect.Effect<void, FormRefused>;
  /**
   * Has the payment that was begun taken from what was typed, after which the browser is somewhere else. So this ends only
   * if that was not even tried.
   */
  readonly pay: (begun: Element) => Effect.Effect<void>;
}

/**
 * The form that is on the page now and can be used, if there is one. There is one at most, as an order is paid in one
 * way, and as a browser shows one page, nobody has to provide where it is noted.
 */
export const OpenFields = Context.Reference<Ref.Ref<Filled | null>>("wsctl/components/OpenFields", {
  defaultValue: () => Ref.makeUnsafe<Filled | null>(null),
});

/** What both the form and the payment say of what is paid with it. Stripe refuses a payment that says something else. */
const termsOf = ({ amount, currency, keeps }: ProviderFields & { readonly keeps: boolean }) => ({
  amount,
  currency,
  setupFutureUsage: keeps ? ("off_session" as const) : null,
});

/** Asks Stripe's script for something, which may be broken as whatever others make. */
const asked = <A>(ask: () => PromiseLike<A>) =>
  Effect.tryPromise({ try: ask, catch: () => FormRefused.make({ message: "" }) });

/** Stripe's form before there is a payment. */
const StripeFields = Mount.makeStream(
  "StripeFields",
  { args: { ...ProviderFields.cases.Stripe.fields, keeps: Schema.Boolean } },
  (node: HTMLDivElement, first, changes) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const open = yield* OpenFields;
        const stripe = yield* stripeOf(first.publishableKey, first.locale);
        if (stripe === undefined) return Stream.make(unavailable);
        const elements = stripe.elements({
          mode: "payment",
          captureMethod: "automatic",
          appearance: appearanceOf(node),
          ...termsOf(first),
        });
        const loaded = yield* drawn(elements, node);
        const amount = yield* Ref.make(first.amount);
        const told = (terms: Partial<ReturnType<typeof termsOf>>) =>
          asked(() => Promise.resolve(elements.update(terms)));

        const check = Effect.flatMap(
          asked(() => elements.submit()),
          ({ error }) =>
            error === undefined ? Effect.void : Effect.fail(FormRefused.make({ message: error.message ?? "" })),
        );
        const pay = ({ clientSecret, returnUrl }: Element) =>
          Effect.gen(function* () {
            const found = yield* asked(() => stripe.retrievePaymentIntent(clientSecret));
            const begun = yield* Effect.fromNullishOr(found.paymentIntent);
            // Credit of the account may have paid a part, of which not everybody knows who orders for it.
            if (begun.amount !== (yield* Ref.get(amount))) {
              yield* told({ amount: begun.amount });
              yield* check;
            }
            const confirmParams = { return_url: returnUrl };
            yield* Effect.ignore(asked(() => stripe.confirmPayment({ elements, clientSecret, confirmParams })));
            // Stripe has sent the browser on, unless something went wrong. That can be a card that is declined, or only the
            // connection, so the page does not judge: the server asks Stripe, as it does for all who come back from it.
            const back = new URL(returnUrl);
            back.searchParams.set("payment_intent", begun.id);
            window.location.assign(back);
            return yield* Effect.never;
          }).pipe(Effect.ignore);
        const filled: Filled = { check, pay };
        yield* Effect.addFinalizer(() => Ref.update(open, (now) => (now === filled ? null : now)));

        const followed = Stream.prepend(changes, [first]).pipe(
          Stream.changes,
          // With this one it was made.
          Stream.drop(1),
          Stream.mapEffect((next) => Effect.andThen(Ref.set(amount, next.amount), Effect.ignore(told(termsOf(next))))),
          Stream.drain,
        );
        return Stream.merge(
          // One that is not to be had holds up nobody, as an order can be paid on its own page.
          Stream.tap(loaded, ({ _tag }) => Ref.set(open, _tag === "Ready" ? filled : null)),
          followed,
        );
      }),
    ),
);

/**
 * The form of a provider beside an order that is still to be placed. If it does not come, nothing is lost: the order is
 * then paid on its own page.
 */
export const FieldsOfProvider = Html.component({
  name: "FieldsOfProvider",
  props: Schema.Struct({
    fields: ProviderFields,
    /** Whether what they pay with is to be kept. */
    keeps: Schema.Boolean,
  }),
  model: Schema.Struct({ state: Schema.Literals(["loading", "ready", "missing"]) }),
  message: UiSchema.TaggedEnum({ Reported: { report: Report } }),
}).make({
  init: () => ({ state: "loading" }),
  update: { Reported: (_, { report }) => ({ state: report._tag === "Ready" ? "ready" : "missing" }) },
  view: (h, { state }) => {
    const { fields, keeps } = h.props;
    return h.div
      .class("element")
      .attr("hidden", state === "missing" ? "" : undefined)
      .attr("aria-busy", state === "loading" ? "true" : undefined)
      .onMount(StripeFields({ ...fields, keeps }).pipe(Mount.map((report) => ({ _tag: "Reported" as const, report }))));
  },
});
