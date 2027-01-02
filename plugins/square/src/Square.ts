/**
 * Payments through Square. The customer pays on a checkout page of Square,
 * which belongs to an order there. The order says for what it is paid, as a
 * payment from that page does not. A card that the customer agreed to have
 * kept is made from their payment, and a charge of it pays an order as well.
 *
 * Square signs its notifications, but without a time, so each only names what
 * Square is then asked about.
 *
 * @see https://developer.squareup.com/reference/square
 */
import { Domain, Failure, Gateway, Http, Money, Sameness, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Match, Option, Record, Redacted, Result, Schema, String, Struct } from "effect";
import { Digest, Mac } from "effect/crypto";
import { Base64, Hex } from "effect/encoding";
import { Headers, HttpClientRequest } from "effect/http";

import { absent, allOf, causeOf, connect, fromSquare, saidOf, Sum, toSquare, Trouble, version } from "./Client.ts";

const Settings = Schema.Struct({
  sandbox: Setting.Flag,
  accessToken: Setting.Secret,
  /** An account takes the currency of its country and no other. */
  currency: Setting.Choice(["USD", "AUD", "CAD", "EUR", "GBP", "JPY"]),
  locationId: Setting.OptionalLine.check(Schema.isPattern(/^\w{0,50}$/, Setting.like("A–Z, 0–9"))),
  keepMethods: Setting.Flag,
  signatureKey: Setting.OptionalSecret,
});

const baseOf = ({ sandbox }: typeof Settings.Type): string =>
  sandbox ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com";

/** The names of Square for what it holds. They become parts of addresses. */
const Name = Schema.String.check(Schema.isPattern(/^[\w-]{1,255}$/));
const CardName = Schema.String.check(Schema.isPattern(/^[\w:-]{1,64}$/));

const Location = Schema.Struct({
  location: Schema.Struct({
    id: Name,
    status: absent(Schema.String),
    capabilities: absent(Schema.Array(Schema.String)),
    currency: Domain.CurrencyCode,
    merchant_id: Schema.String,
  }),
});

const Merchant = Schema.Struct({
  merchant: Schema.Struct({ id: Schema.String, business_name: absent(Schema.String) }),
});

const PaymentLink = Schema.Struct({
  payment_link: Schema.Struct({ id: Name, version: Schema.Int, order_id: Name, url: Gateway.Page }),
});

const OrderFields = Schema.Struct({
  id: Name,
  reference_id: absent(Schema.String),
  metadata: absent(Schema.Record(Schema.String, Schema.String)),
  total_money: Sum,
  created_at: Schema.String,
  /** The payments of the order, each by the name of the payment. */
  tenders: absent(Schema.Array(Schema.Struct({ id: Name }))),
});
const Order = Schema.Struct({ order: OrderFields });
type Order = typeof OrderFields.Type;

/** Where a list goes on, if it does. */
const Paged = { cursor: absent(Schema.String) };

const Orders = Schema.Struct({ orders: absent(Schema.Array(OrderFields)), ...Paged });

const Errors = absent(Schema.Array(Trouble));

const PaymentFields = Schema.Struct({
  id: Name,
  status: Schema.String,
  source_type: absent(Schema.String),
  total_money: Sum,
  order_id: absent(Name),
  processing_fee: absent(Schema.Array(Schema.Struct({ amount_money: absent(Sum) }))),
  refund_ids: absent(Schema.Array(Name)),
  card_details: absent(
    Schema.Struct({
      card: absent(Schema.Struct({ card_brand: absent(Schema.String), last_4: absent(Schema.String) })),
      errors: Errors,
    }),
  ),
  wallet_details: absent(Schema.Struct({ brand: absent(Schema.String), errors: Errors })),
  buy_now_pay_later_details: absent(Schema.Struct({ brand: absent(Schema.String), errors: Errors })),
});
const Payment = Schema.Struct({ payment: PaymentFields });
type Payment = typeof PaymentFields.Type;

const Payments = Schema.Struct({ payments: absent(Schema.Array(PaymentFields)), ...Paged });

const CardFields = Schema.Struct({
  id: CardName,
  card_brand: absent(Schema.String),
  last_4: absent(Schema.String),
  exp_month: absent(Schema.Int),
  exp_year: absent(Schema.Int),
  customer_id: absent(Name),
  enabled: absent(Schema.Boolean),
});
const Card = Schema.Struct({ card: CardFields });
type Card = typeof CardFields.Type;

const Cards = Schema.Struct({ cards: absent(Schema.Array(CardFields)) });

const CustomerFields = Schema.Struct({ id: Name, reference_id: absent(Schema.String) });
const Customer = Schema.Struct({ customer: CustomerFields });
const Customers = Schema.Struct({ customers: absent(Schema.Array(CustomerFields)) });

const RefundFields = Schema.Struct({
  id: Name,
  status: absent(Schema.String),
  amount_money: Sum,
  payment_id: absent(Name),
  reason: absent(Schema.String),
});
const Refund = Schema.Struct({ refund: RefundFields });
type Refund = typeof RefundFields.Type;

const DisputeFields = Schema.Struct({
  id: Name,
  amount_money: Sum,
  reason: absent(Schema.String),
  state: Schema.String,
  due_at: absent(Schema.DateTimeUtcFromString),
  disputed_payment: absent(Schema.Struct({ payment_id: absent(Name) })),
});
const Dispute = Schema.Struct({ dispute: DisputeFields });
type Dispute = typeof DisputeFields.Type;

const Disputes = Schema.Struct({ disputes: absent(Schema.Array(DisputeFields)), ...Paged });

const Payouts = Schema.Struct({
  payouts: absent(
    Schema.Array(
      Schema.Struct({
        id: Name,
        status: absent(Schema.String),
        type: absent(Schema.String),
        amount_money: absent(Sum),
        arrival_date: absent(Domain.CalendarDate),
        destination: absent(Schema.Struct({ type: absent(Schema.String) })),
      }),
    ),
  ),
  ...Paged,
});

/** What is in a payout. Only the money that customers paid names a payment here. */
const PayoutEntries = Schema.Struct({
  payout_entries: absent(
    Schema.Array(Schema.Struct({ type_charge_details: absent(Schema.Struct({ payment_id: absent(Schema.String) })) })),
  ),
  ...Paged,
});

const Subscription = Schema.Struct({
  subscription: Schema.Struct({ id: Name, signature_key: Schema.RedactedFromValue(Schema.String) }),
});
const Subscriptions = Schema.Struct({
  subscriptions: absent(Schema.Array(Schema.Struct({ id: Name, notification_url: absent(Schema.String) }))),
  ...Paged,
});

const Told = Schema.Struct({
  merchant_id: Schema.String,
  type: Schema.String,
  data: Schema.Struct({ id: absent(Schema.String) }),
});

/** What Square tells wsctl of. */
const events = [
  "payment.created",
  "payment.updated",
  "refund.created",
  "refund.updated",
  "dispute.created",
  "dispute.state.updated",
  "card.automatically_updated",
  "card.updated",
  "card.disabled",
  "card.forgotten",
];

/** So many days before it arrives a payout can have been made, over weekends and holidays. */
const underwayFor = 14;

/** What customers call the cards and the other ways to pay that the page offers. Any other is left without a name. */
const brands: Readonly<Record<string, string>> = {
  AMERICAN_EXPRESS: "American Express",
  CHINA_UNIONPAY: "UnionPay",
  DISCOVER: "Discover",
  DISCOVER_DINERS: "Diners Club",
  EFTPOS: "eftpos",
  INTERAC: "Interac",
  JCB: "JCB",
  MASTERCARD: "Mastercard",
  VISA: "Visa",
  AFTERPAY: "Afterpay",
  CASH_APP: "Cash App Pay",
  CLEARPAY: "Clearpay",
};

const brandOf = (brand: string | null | undefined) => Record.get(brands, brand ?? "");

const labelOf = ({ card_brand: brand, last_4: last }: Pick<Card, "card_brand" | "last_4">) =>
  String.trim(`${Option.getOrElse(brandOf(brand), () => "")} •••• ${last ?? ""}`);

/** With what a payment was made, as its payer knows it. */
const methodOf = ({
  buy_now_pay_later_details: later,
  card_details: details,
  wallet_details: wallet,
}: Payment): { readonly method?: string } => {
  if (details?.card) return { method: labelOf(details.card) };
  return Option.match(brandOf(wallet?.brand ?? later?.brand), { onNone: () => ({}), onSome: (method) => ({ method }) });
};

/** A card that can be charged, as its holder knows it. */
const keptOf = (card: Card): Gateway.Kept => ({
  token: Redacted.make(card.id),
  label: labelOf(card),
  expires: Option.getOrNull(
    Schema.decodeOption(Gateway.Month)(`${card.exp_year ?? ""}-${String.padStart(2, "0")(`${card.exp_month ?? ""}`)}`),
  ),
});

/** What of a payable an order is for. Square takes 40 characters. */
const markOf = ({ payableId, turn }: Pick<Gateway.Payable, "payableId" | "turn">) => `${payableId}/${turn}`;

const payableOf = ({ reference_id: mark }: Order) => Gateway.payableIn(String.split("/")(mark ?? "")[0]);

/** What is sold with an order: what is to be paid, in one line. */
const linesFor = (description: string, price: Sum) => [
  { name: String.slice(0, 500)(description), quantity: "1", base_price_money: price },
];

const underway = ["APPROVED", "PENDING"];
const unpaid = ["CANCELED", "FAILED"];

/** How a payment stands. */
const outcomeOf = (payment: Payment, payableId: Gateway.PayableId, kept: Gateway.Kept | null) => {
  const own = { payableId, reference: payment.id };
  const { status } = payment;
  if (Array.contains(underway, status)) return Effect.succeed<Gateway.Event>({ _tag: "Pending", ...own });
  if (Array.contains(unpaid, status)) {
    const trouble =
      payment.card_details?.errors?.[0] ??
      payment.wallet_details?.errors?.[0] ??
      payment.buy_now_pay_later_details?.errors?.[0];
    return Effect.succeed<Gateway.Event>({
      _tag: "Failed",
      ...own,
      ...(trouble === undefined ? { reason: status } : { reason: saidOf(trouble), cause: causeOf(trouble) }),
    });
  }
  if (status !== "COMPLETED") return Failure.undocumented;
  // Square works its fee out some seconds later.
  const fees = Array.flatMap(payment.processing_fee ?? [], ({ amount_money: fee }) => Array.fromNullishOr(fee?.amount));
  const { currency } = payment.total_money;
  return Effect.succeed<Gateway.Event>({
    _tag: "Paid",
    ...own,
    amount: fromSquare(payment.total_money),
    fee: Array.isReadonlyArrayNonEmpty(fees) ? fromSquare({ amount: Money.Amount.sumAll(fees), currency }) : null,
    kept,
    ...methodOf(payment),
  });
};

/** How a refund stands. Until it is made there is nothing to tell. */
const refundedBy = (payment: string, { amount_money: amount, id: reference, status }: Refund) => {
  const own = { payment, reference };
  if (status === "PENDING") return Effect.succeed<ReadonlyArray<Gateway.Event>>([]);
  if (status === "COMPLETED")
    return Effect.succeed<ReadonlyArray<Gateway.Event>>([{ _tag: "Refunded", ...own, amount: fromSquare(amount) }]);
  return status === "REJECTED" || status === "FAILED"
    ? Effect.succeed<ReadonlyArray<Gateway.Event>>([{ _tag: "RefundFailed", ...own, reason: status }])
    : Failure.undocumented;
};

/** Where disputes stand. In an inquiry the bank only asks at first, and Square wants the same of the seller. */
const states: Readonly<Record<string, Gateway.DisputeState>> = {
  INQUIRY_EVIDENCE_REQUIRED: "answer",
  INQUIRY_PROCESSING: "waits",
  INQUIRY_CLOSED: "won",
  EVIDENCE_REQUIRED: "answer",
  PROCESSING: "waits",
  WON: "won",
  LOST: "lost",
  ACCEPTED: "lost",
};

const disputeCauses: Readonly<Record<string, Gateway.DisputeCause>> = {
  AMOUNT_DIFFERS: "wrong_amount",
  CANCELLED: "cancelled",
  CUSTOMER_REQUESTS_CREDIT: "not_refunded",
  DUPLICATE: "duplicate",
  NO_KNOWLEDGE: "unauthorized",
  NOT_AS_DESCRIBED: "not_as_described",
  NOT_RECEIVED: "not_received",
  PAID_BY_OTHER_MEANS: "duplicate",
};

const disputedBy = (payment: string, dispute: Dispute) => {
  const { amount_money: amount, due_at: dueBy = null, id: reference, reason } = dispute;
  return Option.match(Record.get(states, dispute.state), {
    onNone: () => Failure.undocumented,
    onSome: (state) =>
      Effect.succeed<Gateway.Event>({
        _tag: "Disputed",
        payment,
        reference,
        amount: fromSquare(amount),
        reason: reason ?? dispute.state,
        cause: disputeCauses[reason ?? ""],
        state,
        dueBy: state === "answer" ? dueBy : null,
        fee: null,
        takesBack: true,
      }),
  });
};

/** What the evidence says, by the kinds of Square, in pieces as long as it takes them. */
const textsOf = (evidence: Gateway.Evidence) => {
  const { billingAddress, customerEmailAddress, customerName } = evidence;
  const holder = Array.join(
    Array.filter([customerName, customerEmailAddress, billingAddress], String.isNonEmpty),
    "\n",
  );
  const said = [
    ["PRODUCT_OR_SERVICE_DESCRIPTION", evidence.productDescription],
    ["CARDHOLDER_INFORMATION", holder],
    ["SERVICE_RECEIVED_DOCUMENTATION", evidence.serviceDate],
    ["ONLINE_OR_APP_ACCESS_LOG", evidence.accessActivityLog],
    ["CANCELLATION_OR_REFUND_DOCUMENTATION", evidence.cancellationPolicyDisclosure],
    ["CANCELLATION_OR_REFUND_DOCUMENTATION", evidence.refundPolicyDisclosure],
    ["REBUTTAL_EXPLANATION", evidence.uncategorizedText],
  ] as const;
  return Array.flatMap(said, ([type, text]) =>
    Array.map(Array.chunksOf(Array.fromIterable(text), 500), (piece) => ({
      evidence_type: type,
      evidence_text: Array.join(piece, ""),
    })),
  );
};

/** What each kind of file is to Square. */
const fileTypes: Readonly<Record<Gateway.EvidenceKind, string>> = {
  receipt: "RECEIPT",
  communication: "CARDHOLDER_COMMUNICATION",
  contract: "AUTHORIZATION_DOCUMENTATION",
  service: "SERVICE_RECEIVED_DOCUMENTATION",
  cancellation: "CANCELLATION_OR_REFUND_DOCUMENTATION",
  refund: "CANCELLATION_OR_REFUND_DOCUMENTATION",
  other: "GENERIC_EVIDENCE",
};

const asJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)));

const customerIn = Schema.decodeUnknownOption(Gateway.CustomerId);

export const square = Gateway.make({
  settings: Settings,
  means: "card",
  charges: true,
  notifications: { events, before: "signatureKey" },
  open: Effect.fnUntraced(function* (settings) {
    const { accessToken, keepMethods, locationId, signatureKey } = settings;
    const { verifying: client } = yield* Http.Http;
    const signed = Effect.provideService(Mac.Mac, yield* Mac.Mac);
    const digest = yield* Digest.Digest;
    const { ask, find, get, post, put, remove } = connect(client, baseOf(settings), accessToken);

    /** Names a request, so that Square does it only once. A name has 45 characters at most. */
    const once = (request: string) =>
      digest.digest(Digest.sha256, new TextEncoder().encode(request)).pipe(
        Effect.map((hash) => ({ idempotency_key: Hex.encode(hash.slice(0, 16)) })),
        Effect.orDie,
      );

    /** Where the money is taken. Square calls the first location of an account its main one. */
    const location = Effect.map(
      get(Location, `/locations/${locationId === "" ? "main" : locationId}`),
      Struct.get("location"),
    );
    const placeId = locationId === "" ? Effect.map(location, Struct.get("id")) : Effect.succeed(locationId);

    const paymentOf = (id: string) => Effect.map(get(Payment, `/payments/${id}`), Struct.get("payment"));

    /** A payment of ours with its order. Others may use the same account, and their orders say nothing of a payable. */
    const oursOf = Effect.fn("Square.oursOf")(function* ({ order_id: id }: Payment) {
      if (!id) return Option.none();
      const { order } = yield* get(Order, `/orders/${id}`);
      return Option.map(payableOf(order), (payableId) => ({ order, payableId }));
    });

    /** What is told of a payment, if it is ours. */
    const about = Effect.fnUntraced(function* <E>(
      payment: string | null | undefined,
      tell: (payment: string) => Effect.Effect<ReadonlyArray<Gateway.Event>, E>,
    ) {
      if (!payment) return [];
      return Option.isSome(yield* oursOf(yield* paymentOf(payment))) ? yield* tell(payment) : [];
    });

    /**
     * The card of a payment whose payer wanted it kept. It is named after the payment, so that it is made once, and not
     * anew after its holder had it forgotten.
     */
    const keptBy = Effect.fn("Square.keptBy")(function* (payment: Payment, { metadata }: Order) {
      const customer = metadata?.["keeps"];
      if (!keepMethods || customer === undefined || payment.status !== "COMPLETED" || payment.source_type !== "CARD")
        return null;
      const { cards } = yield* get(Cards, "/cards", { reference_id: payment.id, include_disabled: "true" });
      const made =
        cards?.[0] ??
        (yield* post(Card, "/cards", {
          ...(yield* once(`keep/${payment.id}`)),
          source_id: payment.id,
          card: { customer_id: customer, reference_id: payment.id },
        }).pipe(
          Effect.map(Struct.get("card")),
          // Square keeps no card of a wallet such as Apple Pay, and the payment counts without one.
          Effect.catchIf(Failure.isRefusal, () => Effect.succeed(null)),
        ));
      return made?.enabled ? keptOf(made) : null;
    });

    const toldOf = Effect.fn("Square.toldOf")(function* (payment: Payment) {
      const ours = yield* oursOf(payment);
      if (Option.isNone(ours)) return [];
      const { order, payableId } = ours.value;
      return [yield* outcomeOf(payment, payableId, yield* keptBy(payment, order))];
    });

    const refundsOf = ({ refund_ids: ids }: Payment) =>
      Effect.forEach(ids ?? [], (id) => Effect.map(get(Refund, `/refunds/${id}`), Struct.get("refund")), {
        concurrency: 3,
      });

    const disputed = (dispute: Dispute) =>
      about(dispute.disputed_payment?.payment_id, (payment) => Effect.map(disputedBy(payment, dispute), Array.of));

    /** The customer as Square knows them, to whom the cards that it keeps belong. */
    const customerOf = Effect.fn("Square.customerOf")(function* ({ email, id, name }: Gateway.Holder) {
      const { customers } = yield* post(Customers, "/customers/search", {
        query: { filter: { reference_id: { exact: id } } },
      });
      const known = customers?.[0];
      if (known !== undefined) return known.id;
      const { customer } = yield* post(Customer, "/customers", {
        given_name: name,
        email_address: email,
        reference_id: id,
      });
      return customer.id;
    });

    /** A kept card, if it belongs to a customer of ours. */
    const renewed = Effect.fn("Square.renewed")(function* (id: string) {
      const { card } = yield* get(Card, `/cards/${id}`);
      if (!card.enabled || !card.customer_id) return [];
      const { customer } = yield* get(Customer, `/customers/${card.customer_id}`);
      return Option.isSome(customerIn(customer.reference_id))
        ? [{ _tag: "Renewed", kept: keptOf(card) } satisfies Gateway.Event]
        : [];
    });

    /** A card that is gone, or that can be charged no more. */
    const lapsed = Effect.fn("Square.lapsed")(function* (id: string) {
      const found = yield* find(Card, HttpClientRequest.get(`/cards/${id}`));
      return Option.exists(found, ({ card }) => card.enabled === true)
        ? []
        : [{ _tag: "Lapsed", token: Redacted.make(id) } satisfies Gateway.Event];
    });

    const keeps = keepMethods
      ? {
          // Square does not say how long it knows the name of a request. So what is charged is an order, which can be
          // paid only once, and both it and its payments are looked for before anything is asked for.
          charge: Effect.fn("Square.charge")(function* (
            payable: Gateway.Payable,
            token: Redacted.Redacted,
            started: Gateway.Started,
          ) {
            const { amount, description, payableId } = payable;
            const price = yield* toSquare(amount);
            const { card } = yield* get(Card, `/cards/${yield* Gateway.named(CardName, Redacted.value(token))}`);
            if (!card.enabled || !card.customer_id)
              return yield* Failure.refused("Square does not keep this card any more.", "closed");
            const location_id = yield* placeId;
            const mark = markOf(payable);

            const orders = yield* allOf(
              (after) =>
                post(Orders, "/orders/search", {
                  location_ids: [location_id],
                  query: {
                    filter: {
                      customer_filter: { customer_ids: [card.customer_id] },
                      state_filter: { states: ["OPEN", "COMPLETED"] },
                    },
                    sort: { sort_field: "CREATED_AT", sort_order: "DESC" },
                  },
                  ...after,
                }),
              Struct.get("orders"),
            );
            const begun = Array.findFirst(
              orders,
              (order) => order.reference_id === mark && order.total_money.amount === price.amount,
            );
            const order = Option.isSome(begun)
              ? begun.value
              : (yield* post(Order, "/orders", {
                  ...(yield* once(`order/${mark}/${price.amount}/${card.customer_id}`)),
                  order: {
                    location_id,
                    reference_id: mark,
                    customer_id: card.customer_id,
                    line_items: linesFor(description, price),
                  },
                })).order;

            const payments = yield* allOf(
              (after) =>
                get(Payments, "/payments", {
                  location_id,
                  begin_time: order.created_at,
                  total: `${price.amount}`,
                  ...after,
                }),
              ({ payments: page }) => page,
            );
            const tried = Array.filter(payments, (payment) => payment.order_id === order.id);
            const named = yield* Effect.forEach(order.tenders ?? [], ({ id }) => paymentOf(id));
            const standing = Array.findFirst([...named, ...tried], ({ status }) => !Array.contains(unpaid, status));
            const payment = Option.isSome(standing)
              ? standing.value
              : (yield* post(Payment, "/payments", {
                  // After a decline it is another try, and until then the same one.
                  ...(yield* once(`charge/${order.id}/${tried.length}`)),
                  source_id: card.id,
                  customer_id: card.customer_id,
                  location_id,
                  order_id: order.id,
                  amount_money: price,
                  note: String.slice(0, 500)(description),
                  customer_details: { customer_initiated: started === "customer", seller_keyed_in: false },
                })).payment;
            const event = yield* outcomeOf(payment, payableId, null);
            return event._tag === "Failed" ? yield* Failure.refused(event.reason, event.cause) : [event];
          }),

          adopt: Effect.fn("Square.adopt")(function* (holder: Gateway.Holder, names: Gateway.KeptNames) {
            // Another system may have written down the customer as well, or nobody else.
            const [owners, [named]] = Array.partition(Redacted.value(names), (name) =>
              String.startsWith("ccof:")(name) ? Result.fail(name) : Result.succeed(name),
            );
            const newest = Effect.fnUntraced(function* () {
              const customer_id = yield* Gateway.named(Name, owners[0]);
              const { cards } = yield* get(Cards, "/cards", { customer_id, sort_order: "DESC" });
              return cards?.[0]?.id;
            });
            const id = yield* Gateway.named(CardName, named ?? (yield* newest()));
            const { card } = yield* get(Card, `/cards/${id}`);
            if (!card.enabled || !card.customer_id)
              return yield* Failure.refused("Nobody can be charged with it any more.", "closed");
            const { customer } = yield* get(Customer, `/customers/${card.customer_id}`);
            const owner = Option.getOrElse(customerIn(customer.reference_id), () => holder.id);
            if (owner !== holder.id) return yield* Failure.refused("It belongs to another customer.");
            // What this customer keeps later belongs to the same one at Square.
            if (customer.reference_id !== holder.id)
              yield* put(Customer, `/customers/${customer.id}`, { reference_id: holder.id });
            return keptOf(card);
          }),
        }
      : {};

    return {
      currencies: [Domain.CurrencyCode.make(settings.currency)],
      isTest: settings.sandbox,

      trial: Effect.gen(function* () {
        const { capabilities, currency, status } = yield* location;
        if (status !== "ACTIVE") return yield* Failure.refused("This location is not active at Square.");
        if (!Array.contains(capabilities ?? [], "CREDIT_CARD_PROCESSING"))
          return yield* Failure.refused("This location cannot take cards yet. Activate that at Square.");
        return currency === settings.currency ? undefined : yield* Failure.refused(`This location takes ${currency}.`);
      }).pipe(Effect.withSpan("Square.trial")),

      merchant: Effect.map(get(Merchant, "/merchants/me"), ({ merchant: { business_name: name, id } }) => ({
        id,
        name: name ?? id,
      })),

      checkout: Effect.fn("Square.checkout")(function* (payable) {
        const { amount, description, holder, payer, returnUrl } = payable;
        const price = yield* toSquare(amount);
        const metadata =
          keepMethods && payable.keeps && holder !== null ? { metadata: { keeps: yield* customerOf(holder) } } : {};
        const options = {
          // What is paid is what is owed, and nothing is sent to anybody.
          allow_tipping: false,
          enable_coupon: false,
          enable_loyalty: false,
          ask_for_shipping_address: false,
          phone_collection: "HIDDEN",
          // A bank can take a transfer back for weeks, which Square does not tell programs.
          accepted_payment_methods: { bank_account: false },
        };
        const { payment_link: link } = yield* post(PaymentLink, "/online-checkout/payment-links", {
          order: {
            location_id: yield* placeId,
            reference_id: markOf(payable),
            line_items: linesFor(description, price),
            ...metadata,
          },
          checkout_options: options,
          pre_populated_data: { buyer_email: payer.email },
          payment_note: String.slice(0, 500)(description),
        });
        // Only now it is known which order the payer comes back from.
        const back = new URL(returnUrl);
        back.searchParams.set("order", link.order_id);
        yield* put(PaymentLink, `/online-checkout/payment-links/${link.id}`, {
          payment_link: { version: link.version, checkout_options: { ...options, redirect_url: back.href } },
        });
        return { _tag: "Redirect", url: link.url };
      }),

      returned: Effect.fn("Square.returned")(function* ({ payableId }, parameters) {
        const id = yield* Gateway.named(Name, parameters["order"]);
        const { order } = yield* get(Order, `/orders/${id}`);
        if (!Option.contains(payableOf(order), payableId))
          return yield* Failure.refused("The payment is for something else.");
        const told = yield* Effect.forEach(
          order.tenders ?? [],
          Effect.fnUntraced(function* (tender) {
            const payment = yield* paymentOf(tender.id);
            return yield* outcomeOf(payment, payableId, yield* keptBy(payment, order));
          }),
        );
        return Gateway.amongAttempts(told);
      }),

      subscribe: Effect.fn("Square.subscribe")(function* (url) {
        const path = "/webhooks/subscriptions";
        const { subscription } = yield* post(Subscription, path, {
          subscription: { name: "wsctl", event_types: events, notification_url: url.href, api_version: version },
        });
        // What another one sends to the same address is signed with another key, and cannot be believed any more.
        const all = yield* allOf(
          (after) => get(Subscriptions, path, { include_disabled: "true", ...after }),
          ({ subscriptions }) => subscriptions,
        );
        yield* Effect.forEach(
          Array.filter(all, (one) => one.notification_url === url.href && one.id !== subscription.id),
          (one) => remove(`${path}/${one.id}`),
          { discard: true },
        );
        return subscription.signature_key;
      }),

      notified: Effect.fn("Square.notified")(function* (notification) {
        const { body, headers, url } = notification;
        const signatures = Option.toArray(
          Headers.get(headers, "x-square-hmacsha256-signature").pipe(
            Option.flatMap((signature) => Result.getSuccess(Base64.decode(signature))),
            Option.map(Hex.encode),
          ),
        );
        if (
          signatureKey === undefined ||
          !(yield* signed(Sameness.isSigned(signatureKey, `${url.href}${body}`, signatures)))
        )
          return yield* Failure.refused("The notification is not signed by Square.");
        const { data, merchant_id: merchant, type } = yield* Gateway.notice(Told)(notification);
        if (!Array.contains(events, type)) return [];
        // An application at Square can serve several sellers.
        if (merchant !== (yield* location).merchant_id) return [];
        const name = Gateway.named(Name, data.id ?? "");
        const card = Gateway.named(CardName, data.id ?? "");
        return yield* Match.value(type).pipe(
          Match.whenOr("payment.created", "payment.updated", () =>
            Effect.flatMap(Effect.flatMap(name, paymentOf), toldOf),
          ),
          Match.whenOr(
            "refund.created",
            "refund.updated",
            Effect.fnUntraced(function* () {
              const { refund } = yield* get(Refund, `/refunds/${yield* name}`);
              return yield* about(refund.payment_id, (payment) => refundedBy(payment, refund));
            }),
          ),
          Match.whenOr(
            "dispute.created",
            "dispute.state.updated",
            Effect.fnUntraced(function* () {
              const { dispute } = yield* get(Dispute, `/disputes/${yield* name}`);
              return yield* disputed(dispute);
            }),
          ),
          Match.whenOr("card.automatically_updated", "card.updated", () => Effect.flatMap(card, renewed)),
          Match.orElse(() => Effect.flatMap(card, lapsed)),
        );
      }),

      lookUp: Effect.fn("Square.lookUp")(function* (reference) {
        const payment = yield* paymentOf(yield* Gateway.named(Name, reference));
        const known = { name: payment.id, amount: fromSquare(payment.total_money) };
        const ours = yield* oursOf(payment);
        if (Option.isNone(ours)) return { ...known, isOurs: false, events: [] };
        const refunds = yield* Effect.forEach(yield* refundsOf(payment), (refund) => refundedBy(payment.id, refund));
        // Square finds no disputes by their payment.
        const disputes = yield* allOf((after) => get(Disputes, "/disputes", after), Struct.get("disputes"));
        const own = Array.filter(disputes, (one) => one.disputed_payment?.payment_id === payment.id);
        return {
          ...known,
          isOurs: true,
          events: [
            yield* outcomeOf(payment, ours.value.payableId, null),
            ...Array.flatten(refunds),
            ...(yield* Effect.forEach(own, (one) => disputedBy(payment.id, one))),
          ],
        };
      }),

      refund: Effect.fn("Square.refund")(function* (reference, amount, key) {
        const payment = yield* paymentOf(yield* Gateway.named(Name, reference));
        const { currency } = payment.total_money;
        if (currency !== amount.currency.code) return yield* Failure.refused(`The payment was made in ${currency}.`);
        const back = yield* toSquare(amount);
        // Nothing but the reason comes back with a refund.
        const reason = `wsctl ${key}`;
        const tried = Array.filter(
          yield* refundsOf(payment),
          (refund) => refund.reason === reason && refund.amount_money.amount === back.amount,
        );
        const standing = Array.findFirst(tried, ({ status }) => status !== "REJECTED" && status !== "FAILED");
        const refund = Option.isSome(standing)
          ? standing.value
          : (yield* post(Refund, "/refunds", {
              ...(yield* once(`refund/${key}/${back.amount}/${tried.length}`)),
              payment_id: payment.id,
              amount_money: back,
              reason,
            })).refund;
        const told = yield* refundedBy(payment.id, refund);
        return Array.some(told, ({ _tag }) => _tag === "RefundFailed")
          ? yield* Failure.refused(`The refund is ${refund.status}.`)
          : told;
      }),

      // Evidence that a program brings takes the dispute out of the Dashboard of Square, so none goes
      // there before it is complete.
      answer: Effect.fn("Square.answer")(function* (reference, evidence, submit, files) {
        const path = `/disputes/${yield* Gateway.named(Name, reference)}`;
        if (!submit) return yield* disputed((yield* get(Dispute, path)).dispute);
        yield* Effect.forEach(
          textsOf(evidence),
          Effect.fnUntraced(function* (text, index) {
            const said = `${path}/${index}/${text.evidence_type}/${text.evidence_text}`;
            yield* post(Schema.Struct({}), `${path}/evidence-text`, { ...(yield* once(said)), ...text });
          }),
          { discard: true },
        );
        yield* Effect.forEach(
          files,
          Effect.fnUntraced(function* ({ content, kind, name, type }) {
            const hash = yield* Effect.orDie(digest.digest(Digest.sha256, content));
            const request = yield* Effect.orDie(
              asJson({
                ...(yield* once(`${path}/${kind}/${Hex.encode(hash)}`)),
                evidence_type: fileTypes[kind],
                content_type: type,
              }),
            );
            yield* ask(
              Schema.Struct({}),
              HttpClientRequest.post(`${path}/evidence-files`).pipe(
                HttpClientRequest.bodyFormDataRecord({
                  request: new Blob([request], { type: "application/json" }),
                  // Square takes 40 characters. The end of a name says what kind of file it is.
                  image_file: new File([content], String.slice(-40)(name), { type }),
                }),
              ),
            );
          }),
          { discard: true },
        );
        return yield* disputed((yield* post(Dispute, `${path}/submit-evidence`, {})).dispute);
      }),

      // Square takes 5 MB for each file.
      evidenceFiles: { types: [".jpeg", ".jpg", ".pdf", ".png"], megabytes: 4 },

      accept: Effect.fn("Square.accept")(function* (reference) {
        const id = yield* Gateway.named(Name, reference);
        return yield* disputed((yield* post(Dispute, `/disputes/${id}/accept`, {})).dispute);
      }),

      settlements: Effect.fn("Square.settlements")(function* (since) {
        const location_id = yield* placeId;
        const begin_time = `${Domain.Days.addDays(since, -underwayFor)}T00:00:00Z`;
        const payouts = yield* allOf(
          (after) => get(Payouts, "/payouts", { location_id, begin_time, ...after }),
          Struct.get("payouts"),
        );
        // Square also takes money from the bank, and can pay out to an account that the operator has at Square.
        const sent = Array.flatMap(payouts, ({ amount_money: amount, arrival_date: day, destination, ...payout }) =>
          amount && day && amount.amount > 0 && day >= since && destination?.type === "BANK_ACCOUNT"
            ? [{ amount, day, ...payout }]
            : [],
        );
        return yield* Effect.forEach(
          Array.filter(sent, ({ status }) => status === "SENT" || status === "PAID"),
          Effect.fnUntraced(function* ({ amount, day, id, type }) {
            // What was sent by hand has no entries.
            const entries =
              type === "BATCH"
                ? yield* allOf(
                    (after) => get(PayoutEntries, `/payouts/${id}/payout-entries`, after),
                    (page) => page.payout_entries,
                  )
                : [];
            return {
              reference: id,
              day,
              amount: fromSquare(amount),
              statement: "Square",
              payments: Array.flatMap(entries, ({ type_charge_details: charge }) =>
                Array.fromNullishOr(charge?.payment_id),
              ),
            } satisfies Gateway.Settlement;
          }),
        );
      }),

      ...keeps,

      forget: Effect.fn("Square.forget")(function* (token) {
        const id = yield* Gateway.named(CardName, Redacted.value(token));
        yield* find(Card, HttpClientRequest.post(`/cards/${id}/disable`));
      }),
    } satisfies Gateway.Gateway;
  }),
});
