/**
 * Payments through Adyen, on its hosted page. With the setting to keep payment
 * methods, Adyen keeps what a customer has paid with as a token, which renewals
 * are charged to. A card can also be kept without paying, which Adyen checks
 * with an authorisation of nothing.
 *
 * Adyen can be asked about a payment only as long as its customer comes back.
 * Everything else it tells by notification: its signature proves who it is from
 * and what happened to which payment. Our reference, which is signed too, says
 * what the payment is for. What another program does at the same merchant
 * account has no such reference, and tells nothing.
 *
 * A payment counts as paid once it is authorised, as Adyen captures it by
 * itself. If that fails it is a dispute that is lost at once, and won if Adyen
 * captures the payment after all.
 */
import { type Domain, Failure, Gateway, Http, Money, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { and, eq } from "drizzle-orm";
import { Array, DateTime, Effect, Option, Redacted, Schema, String } from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import { Hex } from "effect/encoding";

import { Amount, connect, done, fromAdyen, Name, toAdyen, understood } from "./Client.ts";
import * as Notifications from "./Notifications.ts";
import { disputes, payments, requests } from "./Tables.ts";

const LivePrefix = Setting.OptionalLine.check(
  Schema.isPattern(/^[A-Za-z\d-]*$/, { expected: "the prefix alone, without the rest of the address" }),
);

const Settings = Schema.Struct({
  merchantAccount: Setting.Line,
  livePrefix: LivePrefix,
  themeId: Setting.OptionalLine,
  keepMethods: Setting.Flag,
  apiKey: Setting.Secret,
  hmacKey: Setting.OptionalSecret,
});

/** Adyen wants to know from which platform a request comes. */
const applicationInfo = { externalPlatform: { name: "wsctl" } };

/** Adyen takes no amount of this size, which means: check what is given, and take nothing. */
const nothing = Money.Amount.zero;

const SessionBegun = Schema.Struct({ id: Name, url: Gateway.Page });

const Session = Schema.Struct({
  reference: Schema.String,
  status: Schema.String,
  /** Those that were authorised, or that take some time. */
  payments: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        pspReference: Name,
        resultCode: Schema.String,
        amount: Amount,
        paymentMethod: Schema.optionalKey(
          Schema.Struct({ type: Schema.optionalKey(Schema.String), brand: Schema.optionalKey(Schema.String) }),
        ),
      }),
    ),
  ),
});

const Charged = Schema.Struct({
  resultCode: Schema.String,
  pspReference: Schema.optionalKey(Name),
  amount: Schema.optionalKey(Amount),
  refusalReason: Schema.optionalKey(Schema.String),
});

/** The bank has not decided yet, or the money takes some days. */
const pending = ["Pending", "Received"];
/** The payment came to nothing. */
const refusals = ["Cancelled", "Error", "Refused"];
/** The bank wants its customer to confirm the payment, who is not there. */
const confirming = ["ChallengeShopper", "IdentifyShopper", "RedirectShopper"];

const StoredMethod = Schema.Struct({
  id: Name,
  type: Schema.optionalKey(Schema.String),
  brand: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
  lastFour: Schema.optionalKey(Schema.String),
  iban: Schema.optionalKey(Schema.String),
  expiryMonth: Schema.optionalKey(Schema.String),
  /** With two digits or with four. */
  expiryYear: Schema.optionalKey(Schema.String),
});
type StoredMethod = typeof StoredMethod.Type;
const StoredMethods = Schema.Struct({ storedPaymentMethods: Schema.optionalKey(Schema.Array(StoredMethod)) });

const Accepted = Schema.Struct({
  disputeServiceResult: Schema.Struct({ success: Schema.Boolean, errorMessage: Schema.optionalKey(Schema.String) }),
});

const Merchant = Schema.Struct({
  id: Schema.String,
  name: Schema.optionalKey(Schema.String),
  captureDelay: Schema.optionalKey(Schema.String),
});

const Webhook = Schema.Struct({ id: Name, url: Schema.String });
const Webhooks = Schema.Struct({ data: Schema.optionalKey(Schema.Array(Webhook)) });
const HmacKey = Schema.Struct({ hmacKey: Schema.RedactedFromValue(Schema.NonEmptyString) });

/** The pages of Adyen in the languages of wsctl. */
const locales: Readonly<Partial<Record<Domain.Language, string>>> = {
  en: "en-US",
  de: "de-DE",
  fr: "fr-FR",
  "pt-BR": "pt-BR",
  ja: "ja-JP",
  "zh-Hans": "zh-CN",
  "zh-Hant": "zh-TW",
};

const localeOf = ({ language }: Gateway.Payer) => {
  const shopperLocale = locales[language];
  return shopperLocale === undefined ? {} : { shopperLocale };
};

/** What whoever pays is told of the reasons that Adyen gives. Those of the systems between the two are not theirs. */
const causes: Readonly<Record<string, Gateway.FailureCause>> = {
  "not enough balance": "funds",
  "withdrawal amount exceeded": "funds",
  "withdrawal count exceeded": "funds",
  "expired card": "expired",
  "invalid card number": "details",
  "invalid pin": "details",
  "cvc declined": "details",
  "avs declined": "details",
  "3d not authenticated": "unconfirmed",
  "3ds authentication error": "unconfirmed",
  "authentication required": "unconfirmed",
  "card requires online pin": "unconfirmed",
  "cvm required restart payment": "unconfirmed",
  "mobile pin required": "unconfirmed",
  "rreq not received from ds": "unconfirmed",
  "not supported": "disallowed",
  "transaction not permitted": "disallowed",
  "restricted card": "disallowed",
  "blocked card": "closed",
  "revocation of auth": "closed",
  "token revoked": "closed",
  cancelled: "abandoned",
  "shopper cancelled": "abandoned",
  refused: "declined",
  referral: "declined",
  "declined non generic": "declined",
  "pin tries exceeded": "declined",
  "acquirer fraud": "declined",
  "issuer suspected fraud": "declined",
  fraud: "declined",
  "fraud cancelled": "declined",
};

const causeOf = (reason: string) => causes[String.replace(/[^a-z\d]+/g, " ")(String.toLowerCase(reason))];

/** The names of cards that are not how Adyen writes them. */
const brands: Readonly<Record<string, string>> = {
  amex: "American Express",
  bcmc: "Bancontact",
  cartebancaire: "Cartes Bancaires",
  cup: "UnionPay",
  diners: "Diners Club",
  discover: "Discover",
  jcb: "JCB",
  maestro: "Maestro",
  mc: "Mastercard",
  visa: "Visa",
};

/** A token and the shopper to whom it belongs, which is what charging it needs. Only the shopper may have a slash. */
const tokenOf = (id: string, shopper: string) => Redacted.make(`${id}/${shopper}`);

const methodOf = (token: Redacted.Redacted) => {
  const text = Redacted.value(token);
  const end = Option.getOrElse(String.indexOf("/")(text), () => text.length);
  return Effect.map(Gateway.named(Name, String.slice(0, end)(text)), (id) => ({
    id,
    shopper: String.slice(end + 1)(text),
  }));
};

/** How the holder knows what is kept. A card ends in a month. */
const describe = ({ brand, expiryMonth, expiryYear, iban, lastFour, name, type = "" }: StoredMethod) => {
  if (iban !== undefined) return { label: `IBAN •••• ${String.slice(-4)(iban)}`, expires: null };
  const called = brands[brand ?? ""] ?? name ?? brand ?? type;
  const month = `20${String.slice(-2)(expiryYear ?? "")}-${String.padStart(2, "0")(expiryMonth ?? "")}`;
  return {
    label: lastFour === undefined ? called : `${called} •••• ${lastFour}`,
    expires: Option.getOrNull(Schema.decodeOption(Gateway.Month)(month)),
  };
};

const keptAs = (shopper: string, method: StoredMethod): Gateway.Kept => ({
  token: tokenOf(method.id, shopper),
  ...describe(method),
});

const customerIn = Schema.decodeUnknownOption(Gateway.CustomerId);

/** Keeping without a payment has no payable, which then has this in its place. */
const keeping = "keep";

/**
 * What our reference of a payment says. It names the payable, and behind it
 * either the customer for whom is kept what they pay with, or the request that
 * charged something kept. Adyen signs it, so nothing else has to be believed.
 */
const aboutOf = (reference: string) => {
  const [first, second = ""] = String.split(reference, "/");
  const customer = customerIn(second);
  return { payableId: Gateway.payableIn(first), customer, request: Option.isNone(customer) ? second : "" };
};

export const adyen = Gateway.make({
  settings: Settings,
  means: "online",
  charges: true,
  notifications: { events: [...Notifications.events, ...Notifications.tokenEvents], before: "hmacKey" },
  open: Effect.fnUntraced(function* ({ apiKey, hmacKey, keepMethods, livePrefix, merchantAccount, themeId }) {
    const { verifying: client } = yield* Http.Http;
    const random = yield* SecureRandom.SecureRandom;
    const withMac = Effect.provideService(Mac.Mac, yield* Mac.Mac);
    const { read, transaction } = yield* Tables.Database;
    const keys = yield* Notifications.keysIn(hmacKey);
    const { get, post, remove } = connect(client, apiKey, livePrefix);
    const isTest = livePrefix === "";
    const account = `/merchants/${encodeURIComponent(merchantAccount)}`;

    const write = <A, E>(change: Effect.Effect<A, E, Tables.Writer>) => Effect.orDie(transaction(change));

    /**
     * The ID of a request that must be done once: the one that was sent for the
     * same before, unless Adyen has said that it failed. It is written down
     * before it is sent, so that no answer that is lost can have it done twice.
     */
    const requestFor = Effect.fnUntraced(function* (task: string) {
      const fresh = Hex.encode(yield* random.randomBytes(16));
      return yield* write(
        Effect.gen(function* () {
          const writer = yield* Tables.Writer;
          yield* writer.insert(requests).values({ id: fresh, task, hasFailed: false }).onConflictDoNothing();
          const [open] = yield* writer
            .select({ id: requests.id })
            .from(requests)
            .where(and(eq(requests.task, task), eq(requests.hasFailed, false)));
          return open?.id ?? fresh;
        }),
      );
    });

    /** Adyen has said no in its answer, so nobody has to be told of it again. */
    const forgetRequest = (id: string) =>
      write(Tables.Writer.use((writer) => writer.delete(requests).where(eq(requests.id, id))));

    /** A request failed after Adyen had taken it. Answers whether there is such a request. */
    const failRequest = (which: { readonly id: string } | { readonly reference: string }) =>
      Effect.map(
        write(
          Tables.Writer.use((writer) =>
            writer
              .update(requests)
              .set({ hasFailed: true })
              .where("id" in which ? eq(requests.id, which.id) : eq(requests.reference, which.reference))
              .returning({ id: requests.id }),
          ),
        ),
        Array.isReadonlyArrayNonEmpty,
      );

    /**
     * What Adyen answers to such a request. That the API key is wrong, or may not
     * do it, says nothing of whether an earlier one went through.
     */
    const answered =
      <S extends Schema.Constraint>(schema: S, id: string) =>
      (answer: Http.Answer) =>
        Effect.tapErrorTag(understood(schema)(answer), "ModuleError", ({ reason }) =>
          reason === "Refused" && answer.status !== 401 && answer.status !== 403 ? forgetRequest(id) : Effect.void,
        );

    /** Notes that a payment is ours, for what is told of it later. */
    const remember = (reference: string) =>
      write(Tables.Writer.use((writer) => writer.insert(payments).values({ reference }).onConflictDoNothing()));

    const isKnown = (reference: string) =>
      read
        .select()
        .from(payments)
        .where(eq(payments.reference, reference))
        .pipe(Effect.map(Array.isReadonlyArrayNonEmpty), Effect.orDie);

    const paid = Effect.fnUntraced(function* (
      payableId: Gateway.PayableId,
      reference: string,
      amount: typeof Amount.Type,
      method?: string,
    ) {
      yield* remember(reference);
      return {
        _tag: "Paid",
        payableId,
        reference,
        amount: fromAdyen(amount),
        // Adyen tells its fees only in reports.
        fee: null,
        // What is kept is told apart from the payment.
        kept: null,
        ...(method === undefined ? {} : { method }),
      } satisfies Gateway.Event;
    });

    const storedOf = (shopper: string) =>
      Effect.map(
        Effect.flatMap(
          get("checkout", "/storedPaymentMethods", { merchantAccount, shopperReference: shopper }),
          understood(StoredMethods),
        ),
        ({ storedPaymentMethods = [] }) => storedPaymentMethods,
      );

    /**
     * Everything that Adyen keeps for a customer of wsctl. What is known here
     * already stays as it is. A key that may not see it must not hold up the
     * payment with which it was left.
     */
    const keptBy = (customerId: Gateway.CustomerId) =>
      storedOf(customerId).pipe(
        Effect.map(
          Array.map((method): Gateway.Event => ({ _tag: "Kept", customerId, kept: keptAs(customerId, method) })),
        ),
        Effect.catchIf(
          ({ reason }) => reason === "Refused",
          () => Effect.succeed([]),
        ),
      );

    /** What the page for a payment has to know of it. */
    interface Visit {
      readonly reference: string;
      readonly shopper: string;
      readonly amount: typeof Amount.Type;
      readonly payer: Gateway.Payer;
      readonly returnUrl: URL;
      /** Whether what is given there is kept, or what was kept before is offered. */
      readonly keeps: boolean;
      readonly offers: boolean;
    }

    const begin = ({ amount, keeps, offers, payer, reference, returnUrl, shopper }: Visit) =>
      Effect.flatMap(
        post("checkout", "/sessions", {
          merchantAccount,
          amount,
          reference,
          returnUrl: returnUrl.href,
          mode: "hosted",
          ...(themeId === "" ? {} : { themeId }),
          ...(payer.country === null ? {} : { countryCode: payer.country }),
          ...localeOf(payer),
          shopperEmail: payer.email,
          shopperReference: shopper,
          ...(offers ? { shopperInteraction: "Ecommerce", recurringProcessingModel: "CardOnFile" } : {}),
          ...(keeps ? { storePaymentMethodMode: "enabled" } : {}),
          applicationInfo,
        }),
        understood(SessionBegun),
      );

    /** What became of a visit to the page. Adyen tells it only together with what it gave the browser on the way back. */
    const sessionOf = Effect.fnUntraced(function* (parameters: Readonly<Record<string, string>>) {
      const { sessionId, sessionResult } = parameters;
      if (sessionId === undefined || sessionResult === undefined) return Option.none();
      const id = yield* Gateway.named(Name, sessionId);
      return Option.some(
        yield* Effect.flatMap(get("checkout", `/sessions/${id}`, { sessionResult }), understood(Session)),
      );
    });

    const keepsMethods = {
      // Adyen wants the security code of a card that its holder pays with, whom its page asks for it.
      chargesAbsentOnly: true,

      charge: Effect.fn("Adyen.charge")(function* (
        { amount: owed, number, payableId, returnUrl, turn }: Gateway.Payable,
        token: Redacted.Redacted,
        started: Gateway.Started,
      ) {
        if (started === "customer")
          return yield* Failure.refused(
            "Adyen wants the security code of a customer who pays, for which it has a page.",
          );
        const { id: storedPaymentMethodId, shopper } = yield* methodOf(token);
        const amount = yield* toAdyen(owed);
        const request = yield* requestFor(`charge/${payableId}/${turn}/${amount.value}/${amount.currency}`);
        const answer = yield* post(
          "checkout",
          "/payments",
          {
            merchantAccount,
            amount,
            reference: `${payableId}/${request}`,
            paymentMethod: { storedPaymentMethodId },
            shopperReference: shopper,
            shopperInteraction: "ContAuth",
            recurringProcessingModel: started === "renewal" ? "Subscription" : "UnscheduledCardOnFile",
            returnUrl: returnUrl.href,
            metadata: { invoice: String.slice(0, 80)(number) },
            applicationInfo,
          },
          request,
        );
        const charged = yield* answered(Charged, request)(answer);
        const { pspReference: reference, refusalReason = charged.resultCode, resultCode } = charged;
        if (Array.contains(refusals, resultCode)) {
          yield* forgetRequest(request);
          return yield* Failure.refused(refusalReason, causeOf(refusalReason));
        }
        if (Array.contains(confirming, resultCode)) {
          yield* forgetRequest(request);
          return yield* Failure.refused("The bank wants its customer to confirm the payment.", "unconfirmed");
        }
        if (reference === undefined) return yield* Failure.undocumented;
        // How it ends is told by notification.
        if (Array.contains(pending, resultCode))
          return [{ _tag: "Pending", payableId, reference } satisfies Gateway.Event];
        if (resultCode !== "Authorised" || charged.amount === undefined)
          return yield* Failure.unreachable(`Adyen gave a result that wsctl does not know: ${resultCode}.`);
        return [yield* paid(payableId, reference, charged.amount)];
      }),

      adopt: Effect.fn("Adyen.adopt")(function* (_customer: Gateway.Holder, names: Gateway.KeptNames) {
        // Adyen knows what it keeps by what the other system calls its customer, and keeps it under that.
        const [shopper, ...ids] = Redacted.value(names);
        const stored = yield* storedOf(shopper);
        const meant = Array.filter(stored, ({ id }) => Array.isReadonlyArrayEmpty(ids) || Array.contains(ids, id));
        const [method, other] = meant;
        if (method === undefined) return yield* Failure.refused("Adyen keeps nothing under this name.", "closed");
        if (other !== undefined)
          return yield* Failure.refused("Adyen keeps several payment methods under this name. Say which one.");
        return keptAs(shopper, method);
      }),

      forget: Effect.fn("Adyen.forget")(function* (token: Redacted.Redacted) {
        const { id, shopper } = yield* methodOf(token);
        const path = `/storedPaymentMethods/${id}`;
        const answer = yield* remove("checkout", path, { merchantAccount, shopperReference: shopper });
        // One that is gone already is forgotten as well.
        yield* answer.status === 404 ? Effect.void : done(answer);
      }),

      keep: Effect.fn("Adyen.keep")(function* ({ currency, customer, returnUrl }: Gateway.Keeping) {
        const before = yield* storedOf(customer.id);
        const { url } = yield* begin({
          reference: `${keeping}/${customer.id}`,
          shopper: customer.id,
          amount: { currency, value: nothing },
          payer: customer,
          returnUrl,
          keeps: true,
          offers: true,
        });
        // Adyen does not say on the way back what is new.
        return {
          _tag: "Redirect",
          url,
          held: Array.join(
            Array.map(before, ({ id }) => id),
            " ",
          ),
        } satisfies Gateway.Begun;
      }),

      kept: Effect.fn("Adyen.kept")(function* (
        customer: Gateway.Holder,
        parameters: Readonly<Record<string, string>>,
        held: string | null,
      ) {
        if (held === null) return yield* Failure.refused("Nothing was begun at Adyen on this visit.");
        const session = yield* sessionOf(parameters);
        if (Option.isNone(session)) return [];
        const { reference, status } = session.value;
        if (reference !== `${keeping}/${customer.id}`)
          return yield* Failure.refused("The payment method is someone else's.");
        if (Array.contains(["canceled", "expired", "refused"], status))
          return yield* Failure.refused("The payment method was not checked.");
        if (status !== "completed") return [];
        const before = String.split(held, " ");
        // One that is not there yet, or that was there before, is told by notification.
        return Array.map(
          Array.filter(yield* storedOf(customer.id), ({ id }) => !Array.contains(before, id)),
          (method): Gateway.Event => ({ _tag: "Kept", customerId: customer.id, kept: keptAs(customer.id, method) }),
        );
      }),
    };

    /** What became of a payment, by what Adyen calls its authorisation. */
    const authorised = Effect.fnUntraced(function* (item: Notifications.Item) {
      const { amount, merchantReference = "", pspReference: reference, reason = "", success } = item;
      const { customer, payableId, request } = aboutOf(merchantReference);
      if (success === "true") {
        const kept = Option.isSome(customer) ? yield* keptBy(customer.value) : [];
        if (Option.isNone(payableId)) return kept;
        if (amount === undefined) return yield* Gateway.undocumentedNotice;
        return [yield* paid(payableId.value, reference, amount), ...kept];
      }
      if (Option.isNone(payableId)) return [];
      // That a charge was refused is known already if Adyen has answered so.
      if (request !== "" && !(yield* failRequest({ id: request }))) return [];
      return [
        {
          _tag: "Failed",
          payableId: payableId.value,
          reference,
          reason,
          cause: causeOf(reason),
        } satisfies Gateway.Event,
      ];
    });

    /**
     * How a dispute stands now, unless something later was told of it before.
     * Adyen names the payment only at the beginning of some.
     */
    const disputed = Effect.fnUntraced(function* (
      item: Notifications.Item,
      reference: string,
      state: Gateway.DisputeState,
    ) {
      const [known] = yield* read.select().from(disputes).where(eq(disputes.reference, reference)).pipe(Effect.orDie);
      const { amount, originalReference = "", reason = "" } = item;
      const payment = originalReference === "" ? known?.payment : originalReference;
      const now = yield* DateTime.now;
      const toldAt = Option.getOrElse(DateTime.make(item.eventDate ?? ""), () => now);
      if (payment === undefined || (known !== undefined && DateTime.isLessThan(toldAt, known.toldAt))) return [];
      if (amount === undefined) return yield* Gateway.undocumentedNotice;
      const told = { payment, toldAt: DateTime.toUtc(toldAt) };
      yield* write(
        Tables.Writer.use((writer) =>
          writer
            .insert(disputes)
            .values({ reference, ...told })
            .onConflictDoUpdate({ target: disputes.reference, set: told }),
        ),
      );
      const ends = DateTime.make(item.additionalData?.defensePeriodEndsAt ?? "");
      return [
        {
          _tag: "Disputed",
          payment,
          reference,
          amount: fromAdyen(amount),
          reason: reason === "" ? item.eventCode : reason,
          cause: Notifications.disputeCauseOf(item),
          state,
          dueBy: state === "answer" ? Option.getOrNull(Option.map(ends, DateTime.toUtc)) : null,
          // Adyen takes one, and tells how much only in reports.
          fee: null,
          takesBack: true,
        } satisfies Gateway.Event,
      ];
    });

    /** What was done with a payment after it was authorised. */
    const changed = Effect.fnUntraced(function* (item: Notifications.Item) {
      const { amount, eventCode, merchantReference = "", pspReference: reference, reason = "", success } = item;
      const payment = item.originalReference ?? "";
      const isOurs = Option.isSome(aboutOf(merchantReference).payableId) || (yield* isKnown(payment));
      if (!isOurs) return [];
      switch (eventCode) {
        case "REFUND_FAILED":
        case "REFUNDED_REVERSED":
          yield* failRequest({ reference });
          return [{ _tag: "RefundFailed", payment, reference, reason } satisfies Gateway.Event];
        case "REFUND":
        case "CANCEL_OR_REFUND":
        case "CANCELLATION":
          if (success !== "true") {
            yield* failRequest({ id: merchantReference });
            return [{ _tag: "RefundFailed", payment, reference, reason } satisfies Gateway.Event];
          }
          if (amount === undefined) return yield* Gateway.undocumentedNotice;
          return [{ _tag: "Refunded", payment, reference, amount: fromAdyen(amount) } satisfies Gateway.Event];
        case "CAPTURE_FAILED":
          return yield* disputed(item, payment, "lost");
        case "CAPTURE": {
          // Every payment is captured. Only one of which that had failed before is worth a word.
          const before = yield* read.$count(disputes, eq(disputes.reference, payment)).pipe(Effect.orDie);
          return before > 0 && success === "true" ? yield* disputed(item, payment, "won") : [];
        }
        default: {
          const state = Notifications.stateOf(item);
          return state === undefined ? [] : yield* disputed(item, reference, state);
        }
      }
    });

    /** What became of something that Adyen keeps, for whomever it keeps it. */
    const tokenTold = Effect.fnUntraced(function* (type: string, shopper: string, id: string) {
      if (type === "recurring.token.disabled")
        return [{ _tag: "Lapsed", token: tokenOf(id, shopper) } satisfies Gateway.Event];
      if (!Array.contains(Notifications.tokenEvents, type)) return [];
      const customer = customerIn(shopper);
      const isNew = type !== "recurring.token.updated";
      // What is kept for another program is not ours. What was taken over from one is known by its token.
      if (isNew && Option.isNone(customer)) return [];
      const method = Array.findFirst(yield* storedOf(shopper), (one) => one.id === id);
      if (Option.isNone(method)) return [];
      const kept = keptAs(shopper, method.value);
      return isNew && Option.isSome(customer)
        ? [{ _tag: "Kept", customerId: customer.value, kept } satisfies Gateway.Event]
        : [{ _tag: "Renewed", kept } satisfies Gateway.Event];
    });

    /** The merchant account, if the key may see it. */
    const merchant = Effect.gen(function* () {
      const answer = yield* get("management", account);
      return answer.status === 401 || answer.status === 403 ? null : yield* understood(Merchant)(answer);
    });

    return {
      isTest,
      disputesPage: new URL(isTest ? "https://ca-test.adyen.com/" : "https://ca-live.adyen.com/"),

      trial: Effect.gen(function* () {
        yield* Effect.flatMap(post("checkout", "/paymentMethods", { merchantAccount, applicationInfo }), done);
        // Nobody is called like this, so that nothing is found. It shows whether the key may see what is kept.
        if (keepMethods) yield* storedOf("wsctl");
        const found = yield* merchant;
        yield* String.toLowerCase(found?.captureDelay ?? "") === "manual"
          ? Failure.refused(
              "The merchant account captures payments by hand, so that Adyen would pay out none of them. " +
                "Set a capture delay in the Customer Area, such as immediate.",
            )
          : Effect.void;
      }).pipe(Effect.withSpan("Adyen.trial")),

      merchant: Effect.map(merchant, (found) => {
        if (found === null) return null;
        // What is kept in the test environment is not there in the live one.
        const name = found.name ?? found.id;
        return isTest ? { id: `${found.id} test`, name: `${name} (test)` } : { id: found.id, name };
      }),

      subscribe: Effect.fn("Adyen.subscribe")(function* (url) {
        const webhooks = `${account}/webhooks`;
        const { id } = yield* Effect.flatMap(
          post("management", webhooks, {
            type: "standard",
            url: url.href,
            description: "wsctl",
            active: true,
            communicationFormat: "json",
            additionalSettings: {
              includeEventCodes: Notifications.events,
              properties: { includeOriginalReferenceForChargebackReversed: true },
            },
          }),
          understood(Webhook),
        );
        const made = yield* Effect.flatMap(
          post("management", `${webhooks}/${id}/generateHmac`, {}),
          understood(HmacKey),
        );
        // Adyen tells a key only once, so what another web hook sends here cannot be believed any more.
        const { data = [] } = yield* Effect.flatMap(
          get("management", webhooks, { pageSize: 100 }),
          understood(Webhooks),
        );
        yield* Effect.forEach(
          Array.filter(data, (one) => one.url === url.href && one.id !== id),
          (one) => Effect.flatMap(remove("management", `${webhooks}/${one.id}`), done),
          { discard: true },
        );
        return made.hmacKey;
      }),

      checkout: Effect.fn("Adyen.checkout")(function* ({ amount, holder, keeps, payableId, payer, returnUrl }) {
        const isKept = keepMethods && keeps && holder !== null;
        const { url } = yield* begin({
          reference: isKept ? `${payableId}/${holder.id}` : payableId,
          // Whoever pays for somebody else must not be shown what that one has kept.
          shopper: holder === null ? payableId : holder.id,
          amount: yield* toAdyen(amount),
          payer,
          returnUrl,
          keeps: isKept,
          offers: keepMethods && holder !== null,
        });
        return { _tag: "Redirect", url };
      }),

      returned: Effect.fn("Adyen.returned")(function* ({ holder, payableId }, parameters) {
        const session = yield* sessionOf(parameters);
        if (Option.isNone(session)) return [];
        const { payments: made = [], reference, status } = session.value;
        const about = aboutOf(reference);
        if (!Option.contains(about.payableId, payableId))
          return yield* Failure.refused("The payment is for something else.");
        if (status === "refused" || status === "canceled" || status === "expired") {
          const cause = status === "refused" ? "declined" : "abandoned";
          const name = parameters["sessionId"] ?? payableId;
          return [{ _tag: "Failed", payableId, reference: name, reason: status, cause } satisfies Gateway.Event];
        }
        const found = yield* Effect.forEach(
          made,
          Effect.fnUntraced(function* ({ amount, paymentMethod, pspReference, resultCode }) {
            if (Array.contains(pending, resultCode))
              return [{ _tag: "Pending", payableId, reference: pspReference } satisfies Gateway.Event];
            return resultCode === "Authorised"
              ? [
                  yield* paid(
                    payableId,
                    pspReference,
                    amount,
                    brands[paymentMethod?.brand ?? paymentMethod?.type ?? ""],
                  ),
                ]
              : [];
          }),
        );
        const isKept = status === "completed" && holder !== null && Option.contains(about.customer, holder.id);
        return [...Gateway.amongAttempts(Array.flatten(found)), ...(isKept ? yield* keptBy(holder.id) : [])];
      }),

      notified: Effect.fn("Adyen.notified")(function* (notification) {
        const notice = yield* Gateway.notice(Notifications.Notice)(notification);
        const genuine = yield* Effect.forEach(Notifications.proofsOf(notice, notification), (proof) =>
          withMac(Notifications.isSigned(keys, proof)),
        );
        if (!Array.every(genuine, Boolean))
          return yield* Failure.refused("The notification is not signed by Adyen with one of the HMAC keys.");
        if ("data" in notice) {
          const { merchantAccount: of, shopperReference, storedPaymentMethodId } = notice.data;
          return of === merchantAccount ? yield* tokenTold(notice.type, shopperReference, storedPaymentMethodId) : [];
        }
        // A web hook of the company tells of all of its merchant accounts.
        const items = Array.filter(
          Array.map(notice.notificationItems, ({ NotificationRequestItem: item }) => item),
          (item) => item.merchantAccountCode === merchantAccount,
        );
        const told = yield* Effect.forEach(items, (item) =>
          item.eventCode === "AUTHORISATION" ? authorised(item) : changed(item),
        );
        return Array.flatten<ReadonlyArray<ReadonlyArray<Gateway.Event>>>(told);
      }),

      refund: Effect.fn("Adyen.refund")(function* (reference, money, key) {
        const payment = yield* Gateway.named(Name, reference);
        const amount = yield* toAdyen(money);
        yield* remember(payment);
        const request = yield* requestFor(`refund/${key}/${amount.value}/${amount.currency}`);
        const answer = yield* post(
          "checkout",
          `/payments/${payment}/refunds`,
          { merchantAccount, amount, reference: request, applicationInfo },
          request,
        );
        const { pspReference } = yield* answered(Schema.Struct({ pspReference: Name }), request)(answer);
        yield* write(
          Tables.Writer.use((writer) =>
            writer.update(requests).set({ reference: pspReference }).where(eq(requests.id, request)),
          ),
        );
        // Adyen looks at it only now, and tells by notification whether the money goes back.
        return [];
      }),

      accept: Effect.fn("Adyen.accept")(function* (dispute) {
        const { disputeServiceResult: result } = yield* Effect.flatMap(
          post("disputes", "/acceptDispute", { disputePspReference: dispute, merchantAccountCode: merchantAccount }),
          understood(Accepted),
        );
        if (!result.success)
          return yield* Failure.refused(
            result.errorMessage ?? "Adyen does not say why the dispute cannot be given up.",
          );
        // That it is lost is told by notification.
        return [];
      }),

      ...(keepMethods ? keepsMethods : {}),
    } satisfies Gateway.Gateway;
  }),
});
