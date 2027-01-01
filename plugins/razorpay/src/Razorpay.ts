/**
 * Payments through Razorpay, on its page. What is to be paid is an order
 * there, which takes the money once: whoever pays a second time gets it back
 * from Razorpay. So everything that is done again for the same amount is done
 * with the same order, which is found by its receipt.
 *
 * With the setting to keep payment methods, a customer who pays gives a
 * mandate as well, as the Reserve Bank of India demands it: for amounts up to
 * a limit, which are debited without them. Razorpay tells them of each debit a
 * day before, so that it takes some days until it is known what became of it.
 *
 * Notifications are signed. wsctl learns from them only what to ask Razorpay
 * about.
 *
 * @see https://razorpay.com/docs/api
 */
import { Failure, Gateway, Http, Money, Sameness, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Duration, Effect, Option, Order, Record, Redacted, Schema, Stream, String } from "effect";
import { Digest, Mac } from "effect/crypto";
import { HttpClientRequest } from "effect/http";

import * as Entities from "./Entities.ts";

/** Whether payments are only tried follows from the key. */
const Settings = Schema.Struct({
  keepMethods: Setting.Flag,
  international: Setting.Flag,
  businessName: Setting.Line,
  keyId: Setting.Line,
  keySecret: Setting.Secret,
  webhookSecret: Setting.Secret,
});

const base = "https://api.razorpay.com/v1";

/** What a debit can take from a card or through UPI before the bank has the customer confirm it: 15,000 rupees. */
const unconfirmed = 15_000_00;

/** What is kept of a customer: whose it is at Razorpay, the mandate, and the telephone number that every debit has to name. */
const Mandate = Schema.TemplateLiteralParser([
  Entities.CustomerName,
  "/",
  Entities.TokenName,
  "/",
  Schema.String.check(Schema.isPattern(/^\+?\d{6,15}$/)),
]);

/** Whether a debit of the amount can be made without the customer. */
const isWithin = (money: Money.Money) =>
  money.currency.code === Entities.rupee && Option.exists(Money.inDecimals(money, 2), (units) => units <= unconfirmed);

const mandateOf = (token: Redacted.Redacted) => Gateway.named(Mandate, Redacted.value(token));

/** Whether the holder or the bank has ended a mandate, for now or for good. */
const ended = (standing: string) =>
  Array.contains(["cancellation_initiated", "cancelled", "gone", "paused", "rejected"], standing);

const keptAs = (customer: string, token: Entities.Token, contact: string): Gateway.Kept => ({
  token: Redacted.make(`${customer}/${token.id}/${contact}`),
  ...Entities.describe(token),
});

/** So long after an attempt to debit a mandate the next one can be made. */
const retryAfter = Duration.hours(36);

/** What a payment that was not made tells on the way back. */
const Attempt = Schema.fromJsonString(Schema.Struct({ payment_id: Entities.PaymentName }));

const PaymentList = Entities.listOf(Entities.Payment);

/** What the bank is told in words, in the order in which it reads it. */
const evidenceText = (evidence: Gateway.Evidence) =>
  Array.join(
    Array.flatMap(
      [
        ["Sold", evidence.productDescription],
        ["Service date", evidence.serviceDate],
        ["Customer", evidence.customerName],
        ["Email", evidence.customerEmailAddress],
        ["Address", evidence.billingAddress],
        ["Use", evidence.accessActivityLog],
        ["Cancellation", evidence.cancellationPolicyDisclosure],
        ["Refunds", evidence.refundPolicyDisclosure],
        ["Further", evidence.uncategorizedText],
      ] as const,
      ([title, text]) => (String.isEmpty(String.trim(text)) ? [] : [`${title}: ${String.trim(text)}`]),
    ),
    "\n",
  );

/** Where Razorpay takes what a file shows. What it has no place for it takes with a word of ours. */
const proofs = {
  receipt: "billing_proof",
  communication: "customer_communication",
  contract: "term_and_conditions",
  service: "proof_of_service",
  cancellation: "cancellation_proof",
  refund: "refund_confirmation",
} as const satisfies Record<Exclude<Gateway.EvidenceKind, "other">, string>;

export const razorpay = Gateway.make({
  settings: Settings,
  means: "online",
  charges: true,
  notifications: {
    events: [
      "payment.authorized",
      "payment.captured",
      "payment.failed",
      "refund.processed",
      "refund.failed",
      "payment.dispute.created",
      "payment.dispute.action_required",
      "payment.dispute.under_review",
      "payment.dispute.won",
      "payment.dispute.lost",
      "payment.dispute.closed",
    ],
    before: "webhookSecret",
  },
  open: Effect.fnUntraced(function* (settings) {
    const { businessName, international, keepMethods, keyId, keySecret, webhookSecret } = settings;
    const { verifying: client } = yield* Http.Http;
    const signed = Effect.provideService(Mac.Mac, yield* Mac.Mac);
    const { digestHex } = yield* Digest.Digest;

    const send = (request: HttpClientRequest.HttpClientRequest) =>
      Http.exchange(client, request.pipe(HttpClientRequest.basicAuth(keyId, keySecret), HttpClientRequest.acceptJson));

    const understood = Effect.fnUntraced(function* <S extends Schema.Constraint>(schema: S, answer: Http.Answer) {
      if (Http.isSuccess(answer)) return yield* Http.json(schema)(answer);
      if (answer.status === 401) return yield* Failure.refused("Razorpay does not accept the API key.");
      const { description, reason } = (yield* Http.json(Entities.Problem)(answer)).error;
      const cause = Entities.causes[reason ?? ""];
      return answer.status === 400 && cause !== undefined
        ? yield* Failure.refused(description, cause)
        : yield* Gateway.failure(answer.status, description);
    });

    const ask = (path: string) => send(HttpClientRequest.get(`${base}${path}`));

    const get = <S extends Schema.Constraint>(schema: S, path: string) =>
      Effect.flatMap(ask(path), (answer) => understood(schema, answer));

    const post = <S extends Schema.Constraint>(
      schema: S,
      path: string,
      body: object,
      headers: Readonly<Record<string, string>> = {},
    ) =>
      Effect.flatMap(
        send(HttpClientRequest.post(`${base}${path}`, { headers }).pipe(HttpClientRequest.bodyJsonUnsafe(body))),
        (answer) => understood(schema, answer),
      );

    /** Asks for something that says nothing more than its address. */
    const bid = (request: HttpClientRequest.HttpClientRequest) =>
      Effect.flatMap(send(request), (answer) => understood(Schema.Unknown, answer));

    /** The same for something that may be gone or belong to another account, of which Razorpay says that it has no such name. */
    const find = Effect.fnUntraced(function* <S extends Schema.Constraint>(schema: S, path: string) {
      const answer = yield* ask(path);
      if (answer.status === 400 || answer.status === 404) return Option.none();
      return Option.some(yield* understood(schema, answer));
    });

    /** All that a list has, so many at a time as Razorpay gives. */
    const allOf = <S extends Schema.Constraint>(
      entry: S,
      path: string,
      parameters: Readonly<Record<string, string>>,
      count: number,
    ) =>
      Stream.paginate(0, (skip) =>
        Effect.map(
          get(
            Entities.listOf(entry),
            `${path}?${new URLSearchParams({ ...parameters, count: `${count}`, skip: `${skip}` })}`,
          ),
          ({ items = [] }) => [items, items.length < count ? Option.none() : Option.some(skip + count)],
        ),
      ).pipe(Stream.runCollect);

    /** A name of forty characters that follows from a text, which is as much as Razorpay takes. */
    const nameFor = (text: string) =>
      Effect.map(digestHex(Digest.sha256, new TextEncoder().encode(text)), String.slice(0, 40));

    const paymentOf = (name: string) => get(Entities.Payment, `/payments/${name}?expand[]=card`);

    /** The customer of Razorpay who gives the mandate. Nothing is kept with one who was there before as somebody else. */
    const customerOf = Effect.fn("Razorpay.customerOf")(function* (holder: Gateway.Holder) {
      const customer = yield* post(Entities.Customer, "/customers", {
        name: holder.name,
        email: holder.email,
        fail_existing: "0",
        notes: { wsctl: holder.id },
      });
      return Entities.marksOf(customer).wsctl === holder.id ? customer.id : null;
    });

    /**
     * The order for what is to be paid now. There is one for it, whoever asks how often, so that nobody can pay twice. One
     * that comes with a mandate is good for a day.
     */
    const orderFor = Effect.fn("Razorpay.orderFor")(function* (payable: Gateway.Payable, customer: string | null) {
      const { payableId, turn } = payable;
      const { code: currency } = payable.amount.currency;
      const amount = yield* Entities.toRazorpay(payable.amount);
      const now = yield* DateTime.now;
      const day = customer === null ? "" : Entities.dayOf(now);
      const receipt = yield* nameFor(`${payableId}/${turn}/${amount}/${currency}/${day}`);
      const made = yield* allOf(Entities.Order, "/orders", { receipt }, 100);
      const same = Array.findFirst(
        made,
        (order) =>
          order.receipt === receipt &&
          order.amount === amount &&
          order.currency === currency &&
          Entities.marksOf(order).wsctl === payableId,
      );
      if (Option.isSome(same)) return same.value;
      const mandate =
        customer === null
          ? {}
          : {
              customer_id: customer,
              token: {
                max_amount: unconfirmed,
                expire_at: Math.floor(DateTime.toEpochMillis(DateTime.add(now, { years: 10 })) / 1000),
                // Invoices differ, and come when they come.
                frequency: "as_presented",
              },
            };
      return yield* post(Entities.Order, "/orders", {
        amount,
        currency,
        receipt,
        // Of two that are made at the same time, Razorpay makes one.
        unique_receipt: true,
        payment_capture: true,
        ...mandate,
        notes: {
          wsctl: payableId,
          invoice: String.slice(0, 256)(payable.number),
          ...(customer === null ? {} : { keeps: "yes" }),
        },
      });
    });

    /** What the customer has agreed to be charged with by paying, if they have. */
    const keptBy = Effect.fn("Razorpay.keptBy")(function* (payment: Entities.Payment, order: Entities.Order) {
      const { contact, customer_id: customer, token_id: token } = payment;
      if (!keepMethods || Entities.marksOf(order).keeps === undefined) return null;
      const mandate = Schema.decodeOption(Mandate)(`${customer ?? ""}/${token ?? ""}/${contact ?? ""}`);
      if (Option.isNone(mandate)) return null;
      const [owner, , name, , telephone] = mandate.value;
      const given = yield* find(Entities.Token, `/customers/${owner}/tokens/${name}`);
      if (Option.isNone(given) || !Array.contains(["confirmed", "initiated"], Entities.standingOf(given.value)))
        return null;
      return keptAs(owner, given.value, telephone);
    });

    /** What was paid back of a payment, or could not be. */
    const refundsOf = (payment: string) => allOf(Entities.Refund, `/payments/${payment}/refunds`, {}, 100);

    /** What has become of a payment for an order of ours, and of the money that went back since. */
    const outcomeOf = Effect.fn("Razorpay.outcomeOf")(function* (
      payment: Entities.Payment,
      order: Entities.Order,
      payableId: Gateway.PayableId,
      isPaidBack: boolean,
    ) {
      const own = { payableId, reference: payment.id };
      if (Entities.isTaken(payment)) {
        const { amount_refunded: back, fee } = payment;
        const paid: Gateway.Event = {
          _tag: "Paid",
          ...own,
          amount: Entities.fromRazorpay(payment),
          fee: typeof fee === "number" ? Entities.fromRazorpay({ amount: fee, currency: Entities.rupee }) : null,
          kept: yield* keptBy(payment, order),
          ...Entities.methodOf(payment),
        };
        const refunds = isPaidBack || (back ?? 0) > 0 ? yield* refundsOf(payment.id) : [];
        return [paid, ...Array.flatMap(refunds, (refund) => Entities.refunded(payment.id, refund))];
      }
      // The order was paid with another payment. What comes beside that, Razorpay gives back by itself.
      if (order.status === "paid") return [];
      if (payment.status === "authorized") return [{ _tag: "Pending", ...own } satisfies Gateway.Event];
      if (payment.status === "refunded")
        return [{ _tag: "Failed", ...own, reason: "Razorpay gave it back untaken." } satisfies Gateway.Event];
      if (payment.status !== "failed") return [];
      const reason = payment.error_description ?? payment.error_reason ?? payment.status;
      const cause = Entities.causes[payment.error_reason ?? ""];
      return [{ _tag: "Failed", ...own, reason, cause } satisfies Gateway.Event];
    });

    /** The order that a payment is for, if wsctl made it, and what it pays. */
    const ownerOf = Effect.fn("Razorpay.ownerOf")(function* ({ order_id: id }: Entities.Payment) {
      if (id === undefined || id === null) return Option.none();
      const order = yield* get(Entities.Order, `/orders/${id}`);
      return Option.map(Gateway.payableIn(Entities.marksOf(order).wsctl), (payableId) => ({ order, payableId }));
    });

    /**
     * Takes the money that the bank has set aside for a payment. Razorpay does so by itself too, and may have been first, so
     * the payment says afterwards how it stands.
     */
    const taken = Effect.fn("Razorpay.taken")(function* (payment: Entities.Payment, order: Entities.Order) {
      if (payment.status !== "authorized" || order.status === "paid") return payment;
      const { amount, currency, id } = payment;
      yield* send(
        HttpClientRequest.post(`${base}/payments/${id}/capture`).pipe(
          HttpClientRequest.bodyJsonUnsafe({ amount, currency }),
        ),
      );
      return yield* paymentOf(id);
    });

    /** All disputes of a payment. Razorpay lists those of all payments. */
    const disputesOf = (payment: Entities.Payment) =>
      Effect.map(
        allOf(Entities.Dispute, "/disputes", { from: `${payment.created_at}` }, 100),
        Array.filter((dispute) => dispute.payment_id === payment.id),
      );

    const disputeOf = (reference: string) =>
      Effect.flatMap(Gateway.named(Entities.DisputeName, reference), (name) =>
        get(Entities.Dispute, `/disputes/${name}`),
      );

    const upload = ({ content, name, type }: Gateway.EvidenceFile) =>
      Effect.flatMap(
        send(
          HttpClientRequest.post(`${base}/documents`).pipe(
            HttpClientRequest.bodyFormDataRecord({
              purpose: "dispute_evidence",
              file: new File([content], name, { type }),
            }),
          ),
        ),
        (answer) => Effect.map(understood(Schema.Struct({ id: Schema.String }), answer), ({ id }) => id),
      );

    const keeps = keepMethods
      ? {
          // A debit takes a day at least. On the page, a customer pays at once.
          chargesAbsentOnly: true,

          charge: Effect.fn("Razorpay.charge")(function* (
            payable: Gateway.Payable,
            token: Redacted.Redacted,
            started: Gateway.Started,
          ) {
            if (started === "customer")
              return yield* Failure.refused(
                "Razorpay debits a mandate only without the customer, who pays on its page instead.",
              );
            const [customer, , name, , contact] = yield* mandateOf(token);
            const { amount, description, payableId, payer } = payable;
            if (amount.currency.code !== Entities.rupee)
              return yield* Failure.refused("Razorpay debits mandates in INR only.", "disallowed");

            const order = yield* orderFor(payable, null);
            const told = Effect.fnUntraced(function* (id: string) {
              const payment = yield* Effect.flatMap(paymentOf(id), (one) => taken(one, order));
              return payment.status === "created"
                ? [{ _tag: "Pending", payableId, reference: id } satisfies Gateway.Event]
                : yield* outcomeOf(payment, order, payableId, false);
            });

            // An answer may have been lost, so what there is already for the order counts before anything is debited.
            const { items = [] } = yield* get(PaymentList, `/orders/${order.id}/payments`);
            const paid = Array.findFirst(items, Entities.isTaken);
            if (Option.isSome(paid)) return yield* told(paid.value.id);
            const debits = Array.filter(items, ({ token_id: id, status }) => id === name || status === "authorized");
            const underway = Array.findFirst(debits, ({ status }) => status !== "failed" && status !== "refunded");
            if (Option.isSome(underway))
              return Array.contains(["authorized", "created"], underway.value.status)
                ? yield* told(underway.value.id)
                : yield* Failure.undocumented;
            // Razorpay wants a day and a half between two attempts. Until then, the one that failed is the answer.
            const since = DateTime.toEpochMillis(DateTime.subtractDuration(yield* DateTime.now, retryAfter)) / 1000;
            const failed = Array.findFirst(debits, (debit) => debit.status === "failed" && debit.created_at > since);
            if (Option.isSome(failed)) return yield* told(failed.value.id);

            const given = yield* find(Entities.Token, `/customers/${customer}/tokens/${name}`);
            const standing = Option.match(given, { onNone: () => "gone", onSome: Entities.standingOf });
            if (Option.isNone(given) || standing !== "confirmed")
              return yield* Failure.refused(`The mandate is ${standing}.`, ended(standing) ? "closed" : undefined);
            const { max_amount: most, method } = given.value;
            if ((method === "card" || method === "upi") && !isWithin(amount))
              return yield* Failure.refused(
                "The bank asks its customer about every debit above 15,000 INR.",
                "unconfirmed",
              );
            if (typeof most === "number" && order.amount > most)
              return yield* Failure.refused("The mandate does not allow so large an amount.", "disallowed");

            const debit = yield* post(
              Schema.Struct({ razorpay_payment_id: Entities.PaymentName }),
              "/payments/create/recurring",
              {
                email: payer.email,
                contact,
                amount: order.amount,
                currency: order.currency,
                order_id: order.id,
                customer_id: customer,
                token: name,
                recurring: true,
                ...(method === "upi" ? { method } : {}),
                description,
              },
            );
            return yield* told(debit.razorpay_payment_id);
          }),

          adopt: Effect.fn("Razorpay.adopt")(function* (holder: Gateway.Holder, names: Gateway.KeptNames) {
            const named = (beginning: string) =>
              Option.getOrUndefined(Array.findFirst(Redacted.value(names), String.startsWith(beginning)));
            const id = yield* Gateway.named(Entities.CustomerName, named("cust_"));
            const own = named("token_");
            const customer = yield* get(Entities.Customer, `/customers/${id}`);
            if ((Entities.marksOf(customer).wsctl ?? holder.id) !== holder.id)
              return yield* Failure.refused("It belongs to another customer.");
            const path = `/customers/${id}/tokens`;
            const { items = [] } =
              own === undefined
                ? yield* get(Entities.listOf(Entities.Token), path)
                : { items: [yield* get(Entities.Token, `${path}/${yield* Gateway.named(Entities.TokenName, own)}`)] };
            const standing = Array.filter(items, (token) => Entities.standingOf(token) === "confirmed");
            const newest = Array.head(Array.sortWith(standing, ({ created_at: at }) => at, Order.flip(Order.Number)));
            if (Option.isNone(newest))
              return yield* Failure.refused("There is no mandate that can still be charged.", "closed");
            const { contact } = customer;
            if (contact === undefined || contact === null)
              return yield* Failure.refused(
                "Razorpay has no telephone number of the customer, which a debit has to name.",
              );
            const kept = keptAs(id, newest.value, contact);
            yield* mandateOf(kept.token);
            return kept;
          }),

          // Deleting a mandate of UPI hides it at Razorpay only, and cancelling it ends it at the bank.
          forget: Effect.fn("Razorpay.forget")(function* (token: Redacted.Redacted) {
            const [customer, , name] = yield* mandateOf(token);
            const path = `/customers/${customer}/tokens/${name}`;
            const given = yield* find(Entities.Token, path);
            if (Option.isNone(given)) return;
            const isCancelled = Array.contains(
              ["cancelled", "cancellation_initiated", "rejected"],
              Entities.standingOf(given.value),
            );
            if (given.value.method !== "upi") {
              yield* bid(HttpClientRequest.delete(`${base}${path}`));
            } else if (!isCancelled) {
              yield* bid(HttpClientRequest.put(`${base}${path}/cancel`));
            }
          }),
        }
      : {};

    return {
      currencies: international ? Entities.currencies : [Entities.rupee],
      isTest: String.startsWith("rzp_test_")(keyId),
      trial: Effect.asVoid(get(PaymentList, "/payments?count=1")).pipe(Effect.withSpan("Razorpay.trial")),

      checkout: Effect.fn("Razorpay.checkout")(function* (payable) {
        const { amount, cancelUrl, description, holder, payer, returnUrl } = payable;
        const isKept = keepMethods && payable.keeps && isWithin(amount);
        const customer = isKept && holder !== null ? yield* customerOf(holder) : null;
        const order = yield* orderFor(payable, customer);
        if (order.status === "paid") return yield* Failure.refused("Razorpay has taken the money for this already.");
        return {
          _tag: "Posted",
          url: new URL(`${base}/checkout/embedded`),
          fields: {
            key_id: keyId,
            order_id: order.id,
            amount: `${order.amount}`,
            currency: order.currency,
            name: businessName,
            description,
            "prefill[name]": payer.name,
            "prefill[email]": payer.email,
            ...(customer === null ? {} : { customer_id: customer, recurring: "1" }),
            callback_url: returnUrl.href,
            cancel_url: cancelUrl.href,
          },
        } as const;
      }),

      returned: Effect.fn("Razorpay.returned")(function* (payable, parameters) {
        const {
          razorpay_order_id: order = "",
          razorpay_payment_id: name,
          razorpay_signature: signature = "",
          "error[metadata]": metadata = "",
        } = parameters;
        if (name !== undefined && !(yield* signed(Sameness.isSigned(keySecret, `${order}|${name}`, [signature]))))
          return yield* Failure.refused("Razorpay did not sign this.");
        // A payment that was not made comes back unsigned. Razorpay says itself what it was for, and what became of it.
        const attempt = Option.getOrUndefined(Schema.decodeOption(Attempt)(metadata))?.payment_id;
        if (name === undefined && attempt === undefined) return [];
        const payment = yield* paymentOf(yield* Gateway.named(Entities.PaymentName, name ?? attempt));
        const owner = yield* ownerOf(payment);
        if (Option.isNone(owner) || owner.value.payableId !== payable.payableId)
          return yield* Failure.refused("The payment is for something else.");
        const { order: own, payableId } = owner.value;
        return yield* outcomeOf(yield* taken(payment, own), own, payableId, false);
      }),

      notified: Effect.fn("Razorpay.notified")(function* (notification) {
        const signature = notification.headers["x-razorpay-signature"] ?? "";
        if (!(yield* signed(Sameness.isSigned(webhookSecret, notification.body, [signature]))))
          return yield* Failure.refused("The notification is not signed by Razorpay.");
        const { dispute, payment, refund } = (yield* Gateway.notice(Entities.Notice)(notification)).payload;
        const name = payment?.entity.id ?? refund?.entity.payment_id ?? dispute?.entity.payment_id;
        if (name === undefined) return [];
        // One of another account is not known to this one.
        const known = yield* find(Entities.Payment, `/payments/${name}?expand[]=card`);
        if (Option.isNone(known)) return [];
        const owner = yield* ownerOf(known.value);
        if (Option.isNone(owner)) return [];
        const { order, payableId } = owner.value;
        const events = yield* outcomeOf(yield* taken(known.value, order), order, payableId, refund !== undefined);
        return dispute === undefined ? events : [...events, ...Entities.disputed(yield* disputeOf(dispute.entity.id))];
      }),

      lookUp: Effect.fn("Razorpay.lookUp")(function* (reference) {
        const named = Effect.fnUntraced(function* () {
          if (!String.startsWith("order_")(reference)) return yield* Gateway.named(Entities.PaymentName, reference);
          const order = yield* Gateway.named(Entities.OrderName, reference);
          const { items = [] } = yield* get(PaymentList, `/orders/${order}/payments`);
          // The money counts, or else what was tried last.
          const found = Option.orElse(Array.findFirst(items, Entities.isTaken), () =>
            Array.head(Array.sortWith(items, ({ created_at: at }) => at, Order.flip(Order.Number))),
          );
          return Option.isSome(found) ? found.value.id : yield* Failure.refused("Nobody has tried to pay this order.");
        });
        const payment = yield* paymentOf(yield* named());
        const owner = yield* ownerOf(payment);
        const known = { name: payment.id, amount: Entities.fromRazorpay(payment), isOurs: Option.isSome(owner) };
        if (Option.isNone(owner)) return { ...known, events: [] };
        const { order, payableId } = owner.value;
        const disputes = Entities.isTaken(payment) ? yield* disputesOf(payment) : [];
        const events = yield* outcomeOf(payment, order, payableId, true);
        return { ...known, events: [...events, ...Array.flatMap(disputes, Entities.disputed)] };
      }),

      refund: Effect.fn("Razorpay.refund")(function* (reference, money, key) {
        const payment = yield* paymentOf(yield* Gateway.named(Entities.PaymentName, reference));
        if (payment.currency !== money.currency.code)
          return yield* Failure.refused(`The payment was made in ${payment.currency}.`);
        const amount = yield* Entities.toRazorpay(money);
        const tried = Array.filter(
          yield* refundsOf(payment.id),
          (refund) => Entities.marksOf(refund).wsctl === key && refund.amount === amount,
        );
        const standing = Array.findFirst(tried, ({ status }) => status !== "failed");
        const refund = Option.isSome(standing)
          ? standing.value
          : yield* post(
              Entities.Refund,
              `/payments/${payment.id}/refund`,
              { amount, speed: "normal", notes: { wsctl: key } },
              { "X-Refund-Idempotency": yield* nameFor(`refund/${key}/${amount}/${tried.length}`) },
            );
        if (refund.status === "failed") return yield* Failure.refused("The refund failed at Razorpay.");
        return Entities.refunded(payment.id, refund);
      }),

      answer: Effect.fn("Razorpay.answer")(function* (reference, evidence, submit, files) {
        const dispute = yield* disputeOf(reference);
        // It may have gone to the bank already, with an answer that was lost.
        if (dispute.status !== "open") return Entities.disputed(dispute);
        const summary = evidenceText(evidence);
        if (summary.length > 1000)
          return yield* Failure.refused(
            `Razorpay takes 1,000 characters of text for a dispute, and these are ${summary.length}. Say it shorter, and attach the rest as files.`,
          );
        if (submit && Array.isReadonlyArrayEmpty(files))
          return yield* Failure.refused("Razorpay sends evidence to the bank only with one file at least.");
        // Razorpay takes one file of an account after the other.
        const documents = yield* Effect.forEach(files, (file) =>
          Effect.map(upload(file), (id) =>
            file.kind === "other"
              ? (["others", [{ type: "other", document_ids: [id] }]] as const)
              : ([proofs[file.kind], [id]] as const),
          ),
        );
        const request = HttpClientRequest.patch(`${base}/disputes/${dispute.id}/contest`).pipe(
          HttpClientRequest.bodyJsonUnsafe({
            summary,
            ...Record.fromEntries(documents),
            action: submit ? "submit" : "draft",
          }),
        );
        return Entities.disputed(yield* understood(Entities.Dispute, yield* send(request)));
      }),

      // Razorpay takes fifty megabytes for each file.
      evidenceFiles: { types: [".jpeg", ".jpg", ".pdf", ".png"], megabytes: 50 },

      accept: Effect.fn("Razorpay.accept")(function* (reference) {
        const dispute = yield* disputeOf(reference);
        if (dispute.status !== "open") return Entities.disputed(dispute);
        return Entities.disputed(yield* post(Entities.Dispute, `/disputes/${dispute.id}/accept`, {}));
      }),

      settlements: Effect.fn("Razorpay.settlements")(function* (since) {
        const from = `${Entities.secondsAt(since)}`;
        const sent = Array.filter(
          yield* allOf(Entities.Settlement, "/settlements", { from }, 100),
          ({ status }) => status === "processed",
        );
        // What is in them is listed by the month.
        const months = Array.dedupe(Array.map(sent, ({ created_at: at }) => String.slice(0, 7)(Entities.dayAt(at))));
        const settled = yield* Effect.forEach(months, (month) => {
          const [year, number] = String.split("-")(month);
          return allOf(
            Entities.Settled,
            "/settlements/recon/combined",
            { year, month: String.replace(/^0/, "")(number ?? "") },
            1000,
          );
        });
        const payments = Array.filter(Array.flatten(settled), ({ type }) => type === "payment");
        return Array.map(sent, (settlement) => ({
          reference: settlement.id,
          day: Entities.dayAt(settlement.created_at),
          amount: Entities.fromRazorpay(settlement),
          statement: settlement.utr ?? "Razorpay",
          payments: Array.map(
            Array.filter(payments, ({ settlement_id: id }) => id === settlement.id),
            ({ entity_id: id }) => id,
          ),
        }));
      }),

      ...keeps,
    } satisfies Gateway.Gateway;
  }),
});
