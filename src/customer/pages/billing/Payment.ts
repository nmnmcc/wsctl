/**
 * How something is paid, an invoice or several at once: from the credit as far as it goes, and the rest with a payment
 * method that is kept, or at a provider, on its page, in its form, or by a code that a telephone scans. Whoever pays
 * for a customer with a link does so here too, without the credit and what is kept.
 */
import { Array, Effect, Match, Option, pipe, Redacted, Result, Schema, Stream, String } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, Subscription, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { FormFocusInvalid } from "effect/ui/kit";

import * as Action from "#components/Action";
import { Button } from "#components/Button";
import { Check, Radios, Switch, TextField } from "#components/Control";
import { Copyable } from "#components/Copyable";
import { Effects } from "#components/Effects";
import { ProviderForm } from "#components/Element";
import { Leave } from "#components/Leave";
import { foreign, Prose } from "#components/Prose";
import { QrCode } from "#components/QrCode";
import { Facts, Notice } from "#components/Show";
import { Finish } from "#components/Submission";
import { type Wording, Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { OrderId, PayableId, PayMethodId } from "#domain/Ids";
import { OwnInvoiceEntry } from "#domain/Invoices";
import { GatewayName } from "#domain/Modules";
import { Money } from "#domain/Money";
import { Checkout, Receivers, WaysToPay } from "#domain/Payments";
import * as Problem from "#domain/Problem";
import { Email } from "#domain/Text";
import { firstOf } from "#localization/Purchases";

import { commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Entry } from "../store/Quoted.ts";
import { CheckOut } from "./CheckOut.ts";
import { OtherPayment, SharedLink } from "./OtherPayment.ts";
import { AnnounceTransfer } from "./Transferring.ts";
import { taking, takenBy, wayAmong, waysIn } from "./Ways.ts";

/** Whether a code was paid, asked every three seconds while it is shown, until it is. */
class Scanned extends UiHttpApi.QueryService<Scanned>()("customer/Scanned", {
  ...queries,
  group: "billing",
  endpoint: "scanned",
  refetchInterval: (result) => (AsyncResult.isSuccess(result) && result.value.isPaid ? undefined : "3 seconds"),
}) {}
/** The same for whoever pays with a link. */
class ScannedByOther extends UiHttpApi.QueryService<ScannedByOther>()("customer/ScannedByOther", {
  ...queries,
  group: "paymentLinks",
  endpoint: "scanned",
  refetchInterval: (result) => (AsyncResult.isSuccess(result) && result.value.isPaid ? undefined : "3 seconds"),
}) {}
class Pay extends UiHttpApi.CommandService<Pay>()("customer/Pay", {
  ...commands,
  group: "billing",
  endpoint: "pay",
}) {}
class PayFromCredit extends UiHttpApi.CommandService<PayFromCredit>()("customer/PayFromCredit", {
  ...commands,
  group: "billing",
  endpoint: "payFromCredit",
}) {}

const { BankTransfer, SharedTransfer } = Router.navigable(CustomerRoute);

/** The first of those who get the receipt, and how many more do. */
const receivedBy = (words: Wording, { others, to }: Receivers): string =>
  firstOf(words, Array.take(to, 1), to.length + others);

/** For what somebody has just ordered, if it is that. They come back to it from the page of a provider. */
const order = Schema.optionalKey(OrderId);

/** How much the credit pays before this way does, if it pays anything. */
const credit = Schema.optionalKey(Amount.Positive);

/** Where the receipt goes as well, if whoever pays has entered another address than the one that gets it anyway. */
const receiptTo = Schema.optionalKey(Email);
const readEmail = Schema.decodeResult(Email, { reportInput: true });

const CheckOutButton = Action.make(
  "CheckOutButton",
  Schema.Struct({ id: PayableId, gateway: GatewayName, credit, order, keeps: Schema.Boolean, receiptTo }),
  { command: CheckOut, args: ({ id, ...payload }) => ({ params: { id }, payload }) },
);
const PayButton = Action.make(
  "PayButton",
  Schema.Struct({ id: PayableId, payMethodId: PayMethodId, credit, receiptTo }),
  {
    command: Pay,
    args: ({ id, ...payload }) => ({ params: { id }, payload }),
  },
);
const CreditButton = Action.make("CreditButton", Schema.Struct({ id: PayableId, receiptTo }), {
  command: PayFromCredit,
  args: ({ id, ...payload }) => ({ params: { id }, payload }),
});

const Address = Html.ref("PaymentAddress", "form");

const { Elsewhere, Embedded, Scan } = Checkout.cases;
/** What a customer finishes on the page. Everything else leads away from it. */
const Shown = Schema.Union([Embedded, Scan, Elsewhere]);
export const Begun = Schema.Struct({ gateway: GatewayName, shown: Shown });

const Message = UiSchema.TaggedEnum({
  CheckedOut: { checkout: Checkout, gateway: GatewayName },
  Charged: { isBooked: Schema.Boolean },
  /** The money of an order is waited for now, or else its customer has to say when they have sent it. */
  Announced: { gateway: GatewayName, isAwaited: Schema.Boolean },
  ChoseWay: { way: Schema.String },
  SwitchedCredit: { isOn: Schema.Boolean },
  /** They want what they pay with to be kept, or do not want that any more. */
  SwitchedKeeping: { isOn: Schema.Boolean },
  /** They want the receipt at this address. */
  Addressed: { receiptTo: Schema.String },
  /** They want to pay, and that is no address. */
  Mistaken: {},
});

const Paid = UiSchema.TaggedEnum({ Paid: {} });
/** Tells once that a code was paid. */
const whenPaid = <M>(scanned: AsyncResult.AsyncResult<{ readonly isPaid: boolean }, unknown>, message: M) =>
  AsyncResult.isSuccess(scanned) &&
  scanned.value.isPaid &&
  Subscription.make("paid", [], () => Stream.fromEffect(Effect.succeed(message)));

/**
 * Waits for the code to be paid that somebody was given with a link. It asks with that link, which is a secret, and the
 * server sends nothing of what does: whatever stood around it would be made anew before the eyes of whoever pays.
 */
const ScanOfOther = Html.component({
  name: "ScanOfOther",
  props: Schema.Struct({ link: SharedLink, gateway: GatewayName }),
  model: Schema.Null,
  message: Paid,
  events: Paid,
  queries: {
    scanned: {
      query: ScannedByOther,
      args: ({ props: { gateway, link } }) => ({ params: { token: link.token, gateway } }),
    },
  },
}).make({
  init: () => null,
  update: { Paid: ($) => $.emit(Paid.Paid()) },
  subscriptions: ({ queries: { scanned } }) => [whenPaid(scanned, Paid.Paid())],
  parts: ({ queries: { scanned } }) => scanned,
});

const Events = UiSchema.TaggedEnum({
  /** The processor tells later what became of it. The page waits as it does for someone who comes back from there. */
  Begun: {},
  /** It is paid, or the money that the customer sends themselves is waited for. */
  Done: {},
});

export const Payment = Html.component({
  name: "Payment",
  props: Schema.Struct({
    id: PayableId,
    /** What is paid, in a few words. */
    about: Schema.String,
    balance: Money,
    ways: WaysToPay,
    /** What would be charged by itself, which nothing is any more once this is paid. */
    charge: OwnInvoiceEntry.fields.charge,
    /** Who gets the receipt, if that is known. Whoever pays with a link says so themselves. */
    receipt: Schema.optionalKey(Receivers),
    /** What they have chosen already, among the ways. */
    chosen: Schema.optionalKey(Schema.String),
    /** What was begun already, and goes on here. */
    begun: Schema.optionalKey(Begun),
    order,
    /** Whether it begins by itself, in the way that they have chosen with their order. */
    begins: Schema.optionalKey(Schema.Boolean),
    /** Whether they have said already that what they pay with shall be kept. */
    keeps: Schema.optionalKey(Schema.Boolean),
    /** The page that this is in front of, if it is. */
    back: Schema.NullOr(Schema.String),
    /** With what somebody pays who is not the customer. */
    link: Schema.optionalKey(SharedLink),
  }),
  model: Schema.Struct({
    /** Nothing was chosen as long as it is null, and then the first one that is fit stands there. */
    way: Schema.NullOr(Schema.String),
    usesCredit: Schema.Boolean,
    keeps: Schema.Boolean,
    /** What stands in the field for the receipt, once somebody has typed there. */
    receiptTo: Schema.NullOr(Schema.String),
    /** Whether they have tried to pay with that although it is no address. */
    isMistaken: Schema.Boolean,
    /** What the customer finishes on the page, the form of the provider or a code to scan, or why they cannot. */
    shown: Schema.NullOr(Shown),
    gateway: Schema.NullOr(GatewayName),
  }),
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts },
  queries: {
    scanned: {
      query: Scanned,
      args: ({ model: { gateway, shown }, props: { id, link } }) =>
        shown?._tag === "Scan" && gateway !== null && link === undefined ? { params: { id, gateway } } : undefined,
    },
  },
})
  .make({
    init: ($) => {
      const { begins = false, begun, chosen: already = null, id, keeps = false, order: ordered, ways } = $.props;
      const next = $.set({
        way: begun?.gateway ?? already,
        usesCredit: true,
        keeps,
        receiptTo: null,
        isMistaken: false,
        shown: begun?.shown ?? null,
        gateway: begun?.gateway ?? null,
      });
      const chosen = Array.head(ways.gateways);
      if (!begins || ordered === undefined || Option.isNone(chosen)) return next;
      const { gateway } = chosen.value;
      return next.run(
        CheckOut.make({ params: { id }, payload: { gateway, order: ordered, keeps } }).pipe(
          Command.match({
            onSuccess: (checkout) => Message.CheckedOut({ checkout, gateway }),
            // The button is still there, and tells what stands in the way.
            onFailure: () => Message.ChoseWay({ way: gateway }),
          }),
        ),
      );
    },
    update: {
      // What another way has shown is no longer what the customer wants to do.
      ChoseWay: ($, { way }) => ({ ...$.model, way, shown: null, gateway: null }),
      SwitchedCredit: ($, { isOn }) => ({ ...$.model, usesCredit: isOn, shown: null, gateway: null }),
      SwitchedKeeping: ($, { isOn }) => ({ ...$.model, keeps: isOn }),
      Addressed: ($, { receiptTo: typed }) => ({ ...$.model, receiptTo: typed, isMistaken: false }),
      Mistaken: ($) => $.set({ ...$.model, isMistaken: true }).run(FormFocusInvalid.make({ ref: Address })),
      CheckedOut: ($, { checkout, gateway }) =>
        Checkout.match(checkout, {
          Redirect: ({ url }) => $.run(Leave.make({ to: url.href }).pipe(Command.asNoop)),
          Embedded: (shown) => ({ ...$.model, shown, gateway }),
          Transfer: () => {
            const { id, link, order: ordered } = $.props;
            if (ordered !== undefined) {
              return $.run(
                AnnounceTransfer.make({ params: { id, gateway } }).pipe(
                  Command.match({
                    onSuccess: () => Message.Announced({ gateway, isAwaited: true }),
                    onFailure: () => Message.Announced({ gateway, isAwaited: false }),
                  }),
                ),
              );
            }
            return $.run(
              (link === undefined
                ? BankTransfer.push({ params: { id, gateway } })
                : SharedTransfer.push({ params: { token: Redacted.value(link.token), gateway } })
              ).pipe(Command.asNoop),
            );
          },
          Scan: (shown) => ({ ...$.model, shown, gateway }),
          Elsewhere: (shown) => ({ ...$.model, shown, gateway }),
        }),
      // The page of an order says itself where the money goes that is waited for.
      Announced: ($, { gateway, isAwaited }) =>
        isAwaited
          ? $.emit(Events.Done())
          : $.run(BankTransfer.push({ params: { id: $.props.id, gateway } }).pipe(Command.asNoop)),
      Charged: ($, { isBooked }) => $.emit(isBooked ? Events.Done() : Events.Begun()),
    },
    // Once the code is paid, the page shows the invoice as it shows one that was paid elsewhere.
    subscriptions: ({ queries: { scanned } }) => [whenPaid(scanned, Message.Charged({ isBooked: false }))],
    view: (h, { gateway: begunAt, isMistaken, keeps, receiptTo: typed, shown, usesCredit, way: chosen }) => {
      const { texts, words } = h.reads;
      const { format } = words;
      const { common, document } = words.messages;
      const { invoice: own } = texts.billing;
      const { about, back, balance, charge, id, link, order: ordered, receipt, ways } = h.props;
      const money = (amount: Amount.Amount) => format.money({ ...balance, amount });

      const offered = waysIn(words, ways);
      const fromCredit = usesCredit ? ways.credit : Amount.zero;
      const rest = Amount.subtract(balance.amount, fromCredit);
      const way = rest > 0 ? Option.getOrNull(wayAmong(offered, chosen)) : null;
      // Where there is no way to pay the rest, the credit pays what it can.
      const now = way === null ? fromCredit : rest;
      const converts = way?.converts ?? null;
      const taken = takenBy(way, { ...balance, amount: now });
      const label = own.payAmount(format.money(taken));

      const entered = String.trim(typed ?? receipt?.to[0] ?? "");
      const address = entered === "" ? null : readEmail(entered);
      const wrong = address === null ? Option.none() : Result.getFailure(address);
      const email = address === null ? null : Option.getOrNull(Result.getSuccess(address));
      /** One that does not get it anyway. */
      const another = email === null || Array.contains(receipt?.to ?? [], email) ? null : email;
      const extra = another === null ? {} : { receiptTo: another };

      const PayNow = () => {
        if (now <= 0) return null;
        if (Option.isSome(wrong)) return Button(h, { label, look: "main", onPress: Message.Mistaken() });
        if (way === null) {
          return CreditButton(h, {
            props: { subject: { id, ...extra }, label, look: "main" },
            onEmit: { Done: () => Message.Charged({ isBooked: true }) },
          });
        }
        const { by } = way;
        const paid = { id, ...extra, ...(fromCredit > 0 ? { credit: Amount.Positive.make(fromCredit) } : {}) };
        return "gateway" in by
          ? CheckOutButton(h, {
              key: by.gateway,
              props: {
                subject: { ...paid, ...by, keeps, ...(ordered === undefined ? {} : { order: ordered }) },
                label,
                look: "main",
              },
              onEmit: { Done: ({ result }) => Message.CheckedOut({ checkout: result, gateway: by.gateway }) },
            })
          : PayButton(h, {
              key: by.payMethodId,
              props: { subject: { ...paid, ...by }, label, look: "main" },
              onEmit: { Done: ({ result }) => Message.Charged(result) },
            });
      };
      const saying = (text: typeof Scan.Type.text) => {
        const found = words.find(text);
        return found === undefined ? null : h.div.attr("lang", foreign(words, found)).children(Prose(h, found.text));
      };
      const scan = ({ amount, code, expiresAt, text }: typeof Scan.Type) =>
        h.div.class("stack").children(
          saying(text),
          // A telephone cannot scan what it shows itself.
          h.div(Copyable(h, { props: { text: code, label: own.scan.copy } })),
          h.div(QrCode(h, { label: own.scan.label, text: code })),
          Facts(h, [[document.amount, format.money(amount)]]),
          expiresAt !== null && h.p.class("small").children(own.scan.until(format.time(expiresAt))),
        );

      const receivers = [...Array.fromNullishOr(another), ...(receipt?.to ?? [])];
      return h.div.class("stack").children(
        ways.credit > 0 &&
          Switch(h, {
            label: own.useCredit,
            about: money(ways.credit),
            isChecked: usesCredit,
            onToggle: (isOn) => Message.SwitchedCredit({ isOn }),
          }),
        h.div
          .attrs({ "aria-live": "polite", "aria-atomic": "true" })
          .children(
            fromCredit > 0 &&
              h.ul
                .class("brief")
                .children(
                  Entry(h, "about", about, format.money(balance)),
                  Entry(h, "credit", document.credit, money(Amount.negate(fromCredit))),
                ),
            h.p.class("sum-total").children(h.span(own.toPay), h.strong.class("figure").children(money(rest))),
            converts !== null &&
              h.ul
                .class("brief")
                .children(
                  Entry(
                    h,
                    "rate",
                    own.rate,
                    own.rateOf(
                      money(Amount.Amount.make(10 ** balance.currency.decimals)),
                      `${format.exchangeRate(converts.rate)} ${converts.currency.code}`,
                    ),
                  ),
                  Entry(h, "taken", way?.label ?? "", format.money(taken)),
                ),
          ),
        rest > 0 &&
          (Array.isReadonlyArrayNonEmpty(offered)
            ? Radios(h, words, {
                id: h.id("way"),
                name: h.id("way"),
                label: common.payMethods.method,
                options: Array.map(offered, ({ about: known, label: called, notice, value }) => ({
                  value,
                  label: called,
                  about: known === "" ? notice : known,
                })),
                value: way?.value ?? null,
                isRequired: true,
                onPick: (value) => Message.ChoseWay({ way: value }),
              })
            : h.p(own.noWay)),
        // Whoever pays for somebody else leaves nothing here.
        link === undefined &&
          shown === null &&
          way !== null &&
          way.keeps !== "nothing" &&
          Check(h, {
            label: common.payMethods.keeps[way.keeps],
            isChecked: keeps,
            onToggle: (isOn) => Message.SwitchedKeeping({ isOn }),
          }),
        receipt !== undefined &&
          shown === null &&
          now > 0 &&
          h.form
            .ref(Address)
            .attrs({ method: "post", novalidate: "" })
            .on("submit", Option.isSome(wrong) ? Message.Mistaken() : Message.Addressed({ receiptTo: entered }))
            .children(
              TextField(h, words, {
                id: h.id("receipt"),
                name: "receiptTo",
                label: texts.billing.share.receiptTo,
                type: "email",
                autocomplete: "email",
                isRequired: false,
                value: typed ?? receipt.to[0] ?? "",
                problem: pipe(
                  wrong,
                  Option.filter(() => isMistaken),
                  Option.flatMap(({ issue }) => Array.head([...Problem.ofIssue(issue).values()])),
                  Option.map(Match.valueTags(common.problem(format))),
                  Option.getOrUndefined,
                ),
                onUpdate: (next) => Message.Addressed({ receiptTo: next }),
              }),
            ),
        shown?._tag === "Scan" &&
          (link === undefined || begunAt === null
            ? scan(shown)
            : ScanOfOther(h, {
                props: { link, gateway: begunAt },
                view: () => scan(shown),
                onEmit: { Paid: () => Message.Charged({ isBooked: false }) },
              })),
        shown?._tag === "Elsewhere" && Notice(h, "warn", saying(shown.text)),
        shown?._tag === "Embedded" &&
          ProviderForm(h, { key: shown.element.clientSecret, props: { element: shown.element, label } }),
        link !== undefined &&
          shown === null &&
          way !== null &&
          "gateway" in way.by &&
          OtherPayment(h, {
            props: { link, gateway: way.by.gateway, label, effect: taking(way, { ...balance, amount: now }, words) },
            onEmit: { Begun: ({ checkout, gateway }) => Message.CheckedOut({ checkout, gateway }) },
          }),
        link === undefined &&
          shown === null &&
          now > 0 &&
          Effects(h, words, [
            ...(fromCredit > 0
              ? [{ icon: "payment" as const, name: document.credit, end: money(Amount.negate(fromCredit)) }]
              : []),
            ...(way === null ? [] : [taking(way, { ...balance, amount: now }, words)]),
            // Only of what is paid at once it is sure that nothing else is charged.
            ...(charge !== null && (way === null || "payMethodId" in way.by)
              ? [{ icon: "schedule" as const, name: own.chargeOn(format.day(charge.day)), end: own.chargeOff }]
              : []),
            ...(receipt !== undefined && Array.isReadonlyArrayNonEmpty(receivers)
              ? [
                  {
                    icon: "mail" as const,
                    name: own.receipt,
                    end: receivedBy(words, { to: receivers, others: receipt.others }),
                  },
                ]
              : []),
          ]),
        link === undefined &&
          (back === null
            ? shown === null && h.div.class("finish").children(PayNow())
            : Finish(h, words, back, shown === null ? PayNow() : null, label)),
      );
    },
  })
  .pipe(
    Component.provide([
      CheckOut.layer,
      AnnounceTransfer.layer,
      Scanned.layer,
      ScannedByOther.layer,
      Pay.layer,
      PayFromCredit.layer,
    ]),
  );
