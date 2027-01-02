/**
 * Payments through BTCPay Server, on its page. The operator runs it, or
 * somebody whom they trust, and the money goes to their own wallet.
 *
 * An invoice of BTCPay Server is in the currency of the books, and can be paid
 * with several payments, also after it has expired. Each of them is booked by
 * itself once it is settled, so what comes in part or too much is booked as it
 * came, and what has too few confirmations is pending. The rate of an invoice
 * holds until it expires. What comes later is worth what it is worth then, or
 * customers could wait for a better rate, and if the server does not tell that,
 * the staff find out. An invoice that somebody marked as settled by hand
 * brings no money that is not there.
 *
 * BTCPay Server signs its notifications with the secret of the webhook. Each
 * only names an invoice, which is asked of BTCPay Server, since they may come
 * late, twice or in another order.
 *
 * @see https://docs.btcpayserver.org/API/Greenfield/v1/
 */
import { Domain, Failure, Gateway, Http, Money, Sameness, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, BigDecimal, Effect, Option, Order, pipe, Record, Redacted, Schema, String, Struct } from "effect";
import { Mac } from "effect/crypto";
import { Headers, HttpClientRequest } from "effect/http";

const system = "BTCPay Server";

const nothing = BigDecimal.fromBigInt(0n);

/** The names of BTCPay Server for what it keeps. They become parts of addresses. */
const Name = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9]{1,64}$/u, { expected: "an ID of BTCPay Server" }));

const Settings = Schema.Struct({
  address: Setting.Address,
  store: Setting.Line.check(Schema.isPattern(/^[A-Za-z0-9]{1,64}$/u, { expected: "the ID of a store" })),
  apiKey: Setting.Secret,
  webhookSecret: Setting.OptionalSecret,
});

/** What changes something for the books: a payment comes, is settled, or comes no more. */
const events = [
  "InvoiceReceivedPayment",
  "InvoicePaymentSettled",
  "InvoiceSettled",
  "InvoiceExpired",
  "InvoiceInvalid",
];

/** One message, or one for each part of a request that is wrong. */
const Message = Schema.Struct({ message: Schema.String });
const Problem = Schema.Union([Message, Schema.NonEmptyArray(Message)]);

const Server = Schema.Struct({ version: Schema.String });

const Store = Schema.Struct({ id: Name, name: Schema.String });

const Webhook = Schema.Struct({ id: Name, url: Schema.String });
const MadeWebhook = Schema.Struct({ id: Name, secret: Schema.RedactedFromValue(Schema.NonEmptyString) });

/** What a notification is about. Others than those of invoices name none. */
const Notice = Schema.Struct({
  type: Schema.String,
  storeId: Schema.optionalKey(Schema.String),
  invoiceId: Schema.optionalKey(Schema.String),
});

const MadeInvoice = Schema.Struct({ amount: Schema.BigDecimalFromString, checkoutLink: Schema.String });

/** What wsctl gives an invoice to keep: the payable that it pays, and how many decimals the books have in its currency. */
const Marks = Schema.Struct({
  wsctl: Schema.Struct({
    payable: Gateway.PayableId,
    decimals: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 8 })),
  }),
});

const Invoice = Schema.Struct({
  id: Name,
  storeId: Schema.String,
  status: Schema.Literals(["New", "Processing", "Expired", "Invalid", "Settled"]),
  additionalStatus: Schema.String,
  amount: Schema.BigDecimalFromString,
  currency: Schema.String,
  /** Until when its rate holds, in seconds. */
  expirationTime: Schema.Finite,
  metadata: Schema.optionalKey(Schema.Unknown),
});
type Invoice = typeof Invoice.Type;

const Payment = Schema.Struct({
  id: Schema.NonEmptyString,
  /** In seconds. */
  receivedDate: Schema.Finite,
  /** What came, in the currency of the way to pay. */
  value: Schema.BigDecimalFromString,
  /** What of it the operator asks for on top of the invoice, as it costs a fee to spend it again. */
  fee: Schema.BigDecimalFromString,
  status: Schema.Literals(["Invalid", "Processing", "Settled"]),
});

/** A way in which an invoice can be paid, such as `BTC-CHAIN` or `BTC-LN`, with what came by it. */
const Way = Schema.Struct({
  paymentMethodId: Schema.String,
  currency: Schema.NullOr(Schema.String),
  /** What one unit of the currency was worth in that of the invoice when that was made. */
  rate: Schema.BigDecimalFromString,
  payments: Schema.Array(Payment),
});
type Way = typeof Way.Type;

/** What one unit of a currency is worth in another one now. Nothing if no exchange that the store asks knows it. */
const Rate = Schema.Struct({ rate: Schema.NullOr(Schema.BigDecimalFromString) });

/** What one unit of each currency is worth now in that of an invoice, as far as somebody knows. */
type Rates = Readonly<Record<string, BigDecimal.BigDecimal>>;

/** A payment as the books have it. */
interface Came extends Pick<typeof Payment.Type, "id" | "receivedDate" | "status"> {
  readonly method: string;
  /** What came, as people write it. */
  readonly text: string;
  /** In the currency of the invoice, before it is rounded. Nothing if nobody knows. */
  readonly worth: Option.Option<BigDecimal.BigDecimal>;
}

const inOrder = Order.combine(
  Order.mapInput(Order.Number, ({ receivedDate }: Came) => receivedDate),
  Order.mapInput(Order.String, ({ id }: Came) => id),
);

const isLate = ({ expirationTime }: Invoice, { receivedDate }: Pick<Came, "receivedDate">): boolean =>
  receivedDate > expirationTime;

const cameBy =
  (invoice: Invoice, now: Rates) =>
  ({ currency, paymentMethodId, payments, rate }: Way): ReadonlyArray<Came> => {
    const unit = currency ?? paymentMethodId;
    return pipe(
      payments,
      Array.map((payment) => ({ ...payment, net: BigDecimal.subtract(payment.value, payment.fee) })),
      // A payment that is less than its fee brings nothing.
      Array.filter(({ net }) => BigDecimal.isPositive(net)),
      Array.map(({ net, ...payment }) => ({
        ...Struct.pick(payment, ["id", "receivedDate", "status"]),
        method: `${unit}${/-LN(?:URL)?$/u.test(paymentMethodId) ? " Lightning" : ""}`,
        text: `${BigDecimal.format(net)} ${unit}`,
        worth: Option.map(isLate(invoice, payment) ? Record.get(now, unit) : Option.some(rate), (one) =>
          BigDecimal.multiply(net, one),
        ),
      })),
    );
  };

/**
 * What each payment adds to the sum of those before it, where only the sums
 * are rounded: three thirds of an invoice then pay all of it.
 */
const added = (came: ReadonlyArray<Came>, decimals: number): ReadonlyArray<Came> =>
  Array.mapAccum(came, { sum: nothing, rounded: nothing }, (before, one) => {
    if (Option.isNone(one.worth)) return [before, one] as const;
    const sum = BigDecimal.sum(before.sum, one.worth.value);
    const rounded = BigDecimal.round(sum, { scale: decimals, mode: "half-even" });
    return [
      { sum, rounded },
      { ...one, worth: Option.some(BigDecimal.subtract(rounded, before.rounded)) },
    ] as const;
  })[1];

const amountOf = (worth: BigDecimal.BigDecimal, code: Domain.CurrencyCode, decimals: number) =>
  Money.fromDecimal(BigDecimal.format(worth), code, decimals, system);

/** The currency of an invoice. Others than wsctl may use one that no books are in, such as SATS. */
const currencyOf = ({ currency }: Invoice) =>
  Effect.catch(Schema.decodeEffect(Domain.CurrencyCode)(currency), () =>
    Failure.refused(`The invoice is in ${currency}, which is no currency of wsctl.`),
  );

/** What wsctl gave an invoice of the store to keep, if wsctl began it. */
const markOf = ({ metadata, storeId }: Invoice, store: string) =>
  storeId === store
    ? Option.map(Schema.decodeUnknownOption(Marks)(metadata), ({ wsctl }) => wsctl)
    : Option.none<typeof Marks.Type.wsctl>();

/** What has become of an invoice that wsctl began, by all that came for it. */
const outcomeOf = Effect.fnUntraced(function* (
  invoice: Invoice,
  { decimals, payable: payableId }: typeof Marks.Type.wsctl,
  ways: ReadonlyArray<Way>,
  now: Rates,
): Effect.fn.Return<ReadonlyArray<Gateway.Event>, Failure.ModuleError> {
  const { additionalStatus, id, status } = invoice;
  const code = yield* currencyOf(invoice);
  const came = Array.sort(Array.flatMap(ways, cameBy(invoice, now)), inOrder);
  const own = (payment: Came) => ({ payableId, reference: `${id}/${payment.id}` });
  // Whoever marks an invoice as invalid does not expect any more what is not settled.
  const isGivenUp = status === "Invalid" && additionalStatus === "Marked";
  const counted = Array.filter(
    came,
    (payment) => payment.status === "Settled" || (payment.status === "Processing" && !isGivenUp),
  );
  const told = Array.flatten(
    yield* Effect.forEach(
      added(counted, decimals),
      Effect.fnUntraced(function* (payment) {
        if (payment.status === "Processing") return [{ _tag: "Pending", ...own(payment) } satisfies Gateway.Event];
        const { method, text, worth } = payment;
        // Less than the smallest unit is in what came after it.
        if (Option.isSome(worth) && !BigDecimal.isPositive(worth.value)) return [];
        const amount = Option.isNone(worth) ? text : yield* amountOf(worth.value, code, decimals);
        return [{ _tag: "Paid", ...own(payment), amount, fee: null, kept: null, method } satisfies Gateway.Event];
      }),
    ),
  );
  const isOver = status === "Expired" || status === "Invalid";
  if (!isOver || Array.some(counted, (payment) => payment.status === "Processing")) return told;
  const reason = additionalStatus === "None" ? status : `${status} (${additionalStatus})`;
  const cause = status === "Expired" ? "abandoned" : undefined;
  if (Array.isReadonlyArrayEmpty(came)) return [{ _tag: "Failed", payableId, reference: id, reason, cause }];
  // What was replaced or spent elsewhere comes no more, and the books may still wait for it.
  const lost = Array.filter(came, (payment) => !Array.contains(counted, payment));
  return [...told, ...Array.map(lost, (payment) => ({ _tag: "Failed", ...own(payment), reason }) as const)];
});

/** BTCPay Server puts the ID of the invoice in, if the braces of the placeholder are not escaped. */
const returnAddress = (url: URL): string => {
  const address = new URL(url);
  address.searchParams.set("btcpay", "{InvoiceId}");
  return String.replace("%7BInvoiceId%7D", "{InvoiceId}")(address.href);
};

/** The name of a transaction of a blockchain, also with the number of its output. */
const transaction = /^([0-9a-f]{64})(?:-\d+)?$/u;

/** Invoices have had addresses of their own, without that of the store, since 2.4. */
const isTooOld = (version: string): boolean =>
  Option.exists(String.match(/^(\d+)\.(\d+)/u)(version), ([, major, minor]) => {
    const [first, second] = [Number(major), Number(minor)];
    return first < 2 || (first === 2 && second < 4);
  });

export const btcpay = Gateway.make({
  settings: Settings,
  means: "online",
  notifications: { events, before: "webhookSecret" },
  open: Effect.fnUntraced(function* ({ address, apiKey, store, webhookSecret }) {
    const { verifying } = yield* Http.Http;
    const signed = Effect.provideService(Mac.Mac, yield* Mac.Mac);
    const base = `${String.replace(/\/+$/u, "")(address.href)}/api/v1`;

    const send = (request: HttpClientRequest.HttpClientRequest) =>
      Http.exchange(
        verifying,
        request.pipe(
          HttpClientRequest.prependUrl(base),
          HttpClientRequest.setHeader("authorization", `token ${Redacted.value(apiKey)}`),
          HttpClientRequest.acceptJson,
        ),
      );

    const explained = Effect.fnUntraced(function* (answer: Http.Answer) {
      if (answer.status === 401) return yield* Failure.refused(`${system} does not accept the API key.`);
      const problems = Array.ensure(yield* Http.json(Problem)(answer));
      return yield* Gateway.failure(
        answer.status,
        Array.join(
          Array.map(problems, ({ message }) => message),
          " ",
        ),
      );
    });

    const understood =
      <S extends Schema.Constraint>(schema: S) =>
      (answer: Http.Answer) =>
        Http.isSuccess(answer) ? Http.json(schema)(answer) : explained(answer);

    const get = <S extends Schema.Constraint>(
      schema: S,
      path: string,
      urlParams: Readonly<Record<string, string>> = {},
    ) => Effect.flatMap(send(HttpClientRequest.get(path, { urlParams })), understood(schema));

    const post = <S extends Schema.Constraint>(schema: S, path: string, body: object) =>
      Effect.flatMap(
        send(HttpClientRequest.post(path).pipe(HttpClientRequest.bodyJsonUnsafe(body))),
        understood(schema),
      );

    /** What one unit of a currency is worth in another one now, if the key may see it and an exchange says so. */
    const rateNow = (currency: string, other: string) =>
      get(Schema.Tuple([Rate]), `/stores/${store}/rates`, { currencyPair: `${currency}_${other}` }).pipe(
        Effect.map(([{ rate }]) => rate),
        Effect.catchIf(Failure.isRefusal, () => Effect.succeed(null)),
      );

    /** The rates for what came after the one of the invoice was over. */
    const ratesFor = (invoice: Invoice, ways: ReadonlyArray<Way>) =>
      pipe(
        ways,
        Array.filter(({ payments }) => Array.some(payments, (one) => one.status === "Settled" && isLate(invoice, one))),
        Array.flatMap(({ currency }) => Array.fromNullishOr(currency)),
        Array.dedupe,
        Effect.forEach((currency) =>
          Effect.map(rateNow(currency, invoice.currency), (rate) => (rate === null ? [] : [[currency, rate] as const])),
        ),
        Effect.map((found) => Record.fromEntries(Array.flatten(found))),
      );

    /** An invoice as it is now. Of one that is not for wsctl nothing is told. */
    const known = Effect.fn("BtcPay.known")(function* (id: string) {
      const invoice = yield* get(Invoice, `/invoices/${id}`);
      const mark = markOf(invoice, store);
      if (Option.isNone(mark)) return { invoice, payable: null, events: [] };
      // What was replaced or spent elsewhere is told only if it is asked for.
      const ways = yield* get(Schema.Array(Way), `/invoices/${id}/payment-methods`, { onlyAccountedPayments: "false" });
      const now = yield* ratesFor(invoice, ways);
      return { invoice, payable: mark.value.payable, events: yield* outcomeOf(invoice, mark.value, ways, now) };
    });

    /** The invoice that staff look for, by its ID, by what the books call a payment, or by a transaction. */
    const sought = Effect.fnUntraced(function* (reference: string) {
      const [, hash] = Option.getOrElse(String.match(transaction)(reference), (): ReadonlyArray<string> => []);
      if (hash === undefined) return yield* Gateway.named(Name, String.split(reference, "/")[0]);
      const [found] = yield* get(Schema.Array(Schema.Struct({ id: Name })), `/stores/${store}/invoices`, {
        textSearch: hash,
        take: "1",
      });
      return found === undefined
        ? yield* Failure.refused(`The store has no invoice that was paid with ${hash}.`)
        : found.id;
    });

    return {
      trial: Effect.gen(function* () {
        const { version } = yield* get(Server, "/server/info");
        if (isTooOld(version))
          return yield* Failure.refused(`wsctl needs ${system} 2.4 or later, and this is ${version}.`);
        yield* get(Schema.Array(Schema.Struct({ id: Name })), `/stores/${store}/invoices`, { take: "1" });
        return undefined;
      }),

      // The name of the store takes a permission that nothing else needs.
      merchant: Effect.catchIf(get(Store, `/stores/${store}`), Failure.isRefusal, () =>
        Effect.succeed({ id: store, name: store }),
      ),

      checkout: Effect.fn("BtcPay.checkout")(function* (payable) {
        const { amount, description, number, payableId, returnUrl } = payable;
        const { code, decimals } = amount.currency;
        const asked = yield* Money.toDecimal(amount, decimals);
        const made = yield* post(MadeInvoice, `/stores/${store}/invoices`, {
          amount: asked,
          currency: code,
          metadata: {
            wsctl: { payable: payableId, decimals },
            orderId: number,
            itemDesc: description,
          },
          checkout: {
            redirectURL: returnAddress(returnUrl),
            redirectAutomatically: true,
            // The books know no tolerance, so an invoice must not count as paid there with less.
            paymentTolerance: 0,
          },
        });
        // It rounds to the decimals that it has for a currency.
        const exact = Option.filter(BigDecimal.fromString(asked), (wanted) => BigDecimal.equals(wanted, made.amount));
        yield* Money.exactly(exact, amount);
        // It names its page by the address at which it was asked.
        const page = Schema.decodeOption(Gateway.Page)(made.checkoutLink);
        return Option.isSome(page)
          ? ({ _tag: "Redirect", url: page.value } as const)
          : yield* Failure.refused(
              `Customers cannot open ${address.origin}. Enter the address with https at which they reach ${system}.`,
            );
      }),

      returned: Effect.fn("BtcPay.returned")(function* ({ payableId }, parameters) {
        const { events: told, payable } = yield* known(yield* Gateway.named(Name, parameters["btcpay"]));
        return payable === payableId ? told : yield* Failure.refused("The invoice is for something else.");
      }),

      subscribe: Effect.fn("BtcPay.subscribe")(function* (url) {
        const path = `/stores/${store}/webhooks`;
        const { id, secret } = yield* post(MadeWebhook, path, {
          url: url.href,
          enabled: true,
          automaticRedelivery: true,
          authorizedEvents: { everything: false, specificEvents: events },
        });
        // What another webhook sends to the same address is signed with a secret that is not told any more.
        const webhooks = yield* get(Schema.Array(Webhook), path);
        yield* Effect.forEach(
          Array.filter(webhooks, (one) => one.url === url.href && one.id !== id),
          ({ id: former }) =>
            Effect.flatMap(send(HttpClientRequest.delete(`/webhooks/${former}`)), (answer) =>
              Http.isSuccess(answer) || answer.status === 404 ? Effect.void : explained(answer),
            ),
          { discard: true },
        );
        return secret;
      }),

      notified: Effect.fn("BtcPay.notified")(function* (notification) {
        const signatures = Array.map(
          Option.toArray(Headers.get(notification.headers, "btcpay-sig")),
          String.replace(/^sha256=/u, ""),
        );
        if (
          webhookSecret === undefined ||
          !(yield* signed(Sameness.isSigned(webhookSecret, notification.body, signatures)))
        )
          return yield* Failure.refused(`The notification is not signed by ${system}.`);
        const { invoiceId, storeId, type } = yield* Gateway.notice(Notice)(notification);
        // A webhook that somebody tries out names an invoice that nobody has.
        const name = Schema.decodeUnknownOption(Name)(invoiceId);
        if (!Array.contains(events, type) || storeId !== store || Option.isNone(name)) return [];
        return (yield* known(name.value)).events;
      }),

      lookUp: Effect.fn("BtcPay.lookUp")(function* (reference) {
        const { events: told, invoice, payable } = yield* known(yield* sought(reference));
        const code = yield* currencyOf(invoice);
        const decimals = Math.max(Money.usualDecimals(code), invoice.amount.scale);
        return {
          name: invoice.id,
          amount: yield* amountOf(invoice.amount, code, decimals),
          isOurs: payable !== null,
          events: told,
        };
      }),
    } satisfies Gateway.Gateway;
  }),
});
