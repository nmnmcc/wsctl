/** What Razorpay tells of payments and of what belongs to them, and what it means. */
import { Domain, Gateway, Money } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Duration, Effect, Option, pipe, Schema, String } from "effect";

/** The names of Razorpay begin with what they name, such as `pay_` for a payment. They become parts of addresses. */
const nameOf = (kind: string) => Schema.String.check(Schema.isPattern(new RegExp(`^${kind}_[A-Za-z0-9$]{1,40}$`)));

export const PaymentName = nameOf("pay");
export const OrderName = nameOf("order");
export const DisputeName = nameOf("disp");
export const CustomerName = nameOf("cust");
export const TokenName = nameOf("token");

const { Amount } = Money.Amount;
const maybe = <S extends Schema.Constraint>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));

/** What is wrong, in the words of Razorpay, with its reason as one of some words. */
export const Problem = Schema.Struct({
  error: Schema.Struct({ description: Schema.String, reason: maybe(Schema.String) }),
});

/** What Razorpay keeps with something for whoever made it. Without anything it is an empty list. */
const Marks = Schema.Struct({ wsctl: Schema.optionalKey(Schema.String), keeps: Schema.optionalKey(Schema.String) });

/** What wsctl gives something to keep: what it pays or whose it is, and whether the payer is to be charged again. */
export const marksOf = ({ notes }: { readonly notes?: unknown }): typeof Marks.Type =>
  Option.getOrElse(Schema.decodeUnknownOption(Marks)(notes), () => ({}));

export const listOf = <S extends Schema.Constraint>(entry: S) =>
  Schema.Struct({ items: Schema.optionalKey(Schema.Array(entry)) });

export const Order = Schema.Struct({
  id: OrderName,
  amount: Amount,
  currency: Domain.CurrencyCode,
  receipt: maybe(Schema.String),
  status: Schema.String,
  notes: Schema.optionalKey(Schema.Unknown),
});
export type Order = typeof Order.Type;

export const Payment = Schema.Struct({
  id: PaymentName,
  amount: Amount,
  currency: Domain.CurrencyCode,
  status: Schema.String,
  captured: maybe(Schema.Boolean),
  order_id: maybe(OrderName),
  amount_refunded: maybe(Amount),
  method: maybe(Schema.String),
  card: maybe(Schema.Struct({ last4: maybe(Schema.String), network: maybe(Schema.String) })),
  vpa: maybe(Schema.String),
  /** With the taxes on it, in rupees whatever the payment is in. */
  fee: maybe(Amount),
  error_description: maybe(Schema.String),
  error_reason: maybe(Schema.String),
  customer_id: maybe(Schema.String),
  token_id: maybe(Schema.String),
  contact: maybe(Schema.String),
  created_at: Schema.Int,
});
export type Payment = typeof Payment.Type;

export const Refund = Schema.Struct({
  id: nameOf("rfnd"),
  amount: Amount,
  currency: Domain.CurrencyCode,
  status: Schema.String,
  notes: Schema.optionalKey(Schema.Unknown),
});

const Count = Schema.Union([Schema.Int, Schema.String]);

/** What a payer has agreed to be charged with, which Razorpay calls a token and banks a mandate. */
export const Token = Schema.Struct({
  id: TokenName,
  method: Schema.String,
  recurring: maybe(Schema.Boolean),
  recurring_details: maybe(Schema.Struct({ status: maybe(Schema.String) })),
  /** The most that one charge can take. */
  max_amount: maybe(Amount),
  card: maybe(
    Schema.Struct({
      last4: maybe(Schema.String),
      network: maybe(Schema.String),
      expiry_month: maybe(Count),
      expiry_year: maybe(Count),
    }),
  ),
  vpa: maybe(Schema.Struct({ username: maybe(Schema.String), handle: maybe(Schema.String) })),
  bank: maybe(Schema.String),
  created_at: Schema.Int,
});
export type Token = typeof Token.Type;

export const Customer = Schema.Struct({
  id: CustomerName,
  contact: maybe(Schema.String),
  notes: Schema.optionalKey(Schema.Unknown),
});

export const Dispute = Schema.Struct({
  id: DisputeName,
  payment_id: PaymentName,
  amount: Amount,
  currency: Domain.CurrencyCode,
  reason_code: Schema.String,
  reason_description: maybe(Schema.String),
  respond_by: maybe(Schema.Int),
  status: Schema.String,
  phase: Schema.String,
  /** What the bank asks for a dispute that goes on. Only some have it. */
  fee: maybe(Schema.Struct({ amount: Amount, currency: Domain.CurrencyCode, reversed: maybe(Schema.Boolean) })),
});
export type Dispute = typeof Dispute.Type;

/** What Razorpay has sent to the bank. */
export const Settlement = Schema.Struct({
  id: nameOf("setl"),
  amount: Amount,
  currency: Domain.CurrencyCode,
  status: Schema.String,
  /** The number of the transfer, which the bank writes beside it. */
  utr: maybe(Schema.String),
  created_at: Schema.Int,
});

/** What is in a settlement. */
export const Settled = Schema.Struct({
  entity_id: Schema.String,
  type: Schema.String,
  settlement_id: maybe(Schema.String),
});

const entityOf = <F extends Schema.Struct.Fields>(fields: F) =>
  Schema.optionalKey(Schema.Struct({ entity: Schema.Struct(fields) }));

/** What a notification is about. What it says of that counts for nothing, as Razorpay is asked. */
export const Notice = Schema.Struct({
  payload: Schema.Struct({
    payment: entityOf({ id: PaymentName }),
    refund: entityOf({ payment_id: PaymentName }),
    dispute: entityOf({ id: DisputeName, payment_id: PaymentName }),
  }),
});

/** The currencies of Razorpay in whole units, in thousandths and in hundredths. */
const whole = String.split(" ")("BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF");
const thousandths = String.split(" ")("BHD IQD JOD KWD OMR TND");
const hundredths = String.split(" ")(
  "AED ALL AMD AUD AWG AZN BAM BBD BDT BGN BMD BND BOB BRL BSD BTN BWP BZD CAD CHF CNY COP CRC CUP CVE CZK DKK DOP DZD " +
    "EGP ETB EUR FJD GBP GHS GIP GMD GTQ GYD HKD HNL HRK HTG HUF IDR ILS INR JMD KES KGS KHR KYD KZT LAK LKR LRD LSL MAD " +
    "MDL MGA MKD MMK MNT MOP MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SCR " +
    "SEK SGD SLL SOS SVC SZL THB TRY TTD TWD TZS UAH USD UYU UZS XCD YER ZAR ZMW",
);

export const rupee = Domain.CurrencyCode.make("INR");
export const currencies = Array.map(Array.sort(Array.flatten([whole, thousandths, hundredths]), String.Order), (code) =>
  Domain.CurrencyCode.make(code),
);

const decimalsOf = (code: Domain.CurrencyCode) =>
  Array.contains(whole, code) ? 0 : Array.contains(thousandths, code) ? 3 : 2;

/** An amount as Razorpay counts it. Of thousandths it takes only whole hundredths, written with a zero at the end. */
export const toRazorpay = (money: Money.Money) =>
  decimalsOf(money.currency.code) === 3
    ? Effect.map(Money.toUnits(money, 2), (units) => Amount.make(units * 10))
    : Money.toUnits(money, decimalsOf(money.currency.code));

export const fromRazorpay = ({
  amount,
  currency,
}: {
  readonly amount: Money.Amount.Amount;
  readonly currency: Domain.CurrencyCode;
}) => Money.fromUnits(amount, currency, decimalsOf(currency));

/** Razorpay and the banks reckon their days by the time of India. */
const ahead = Duration.minutes(330);

export const dayOf = (at: DateTime.Utc) => Domain.Days.fromMidnight(DateTime.addDuration(at, ahead));
export const dayAt = (seconds: number) => dayOf(DateTime.makeUnsafe(seconds * 1000));
export const secondsAt = (day: Domain.CalendarDate) =>
  DateTime.toEpochMillis(DateTime.subtractDuration(Domain.Days.midnight(day), ahead)) / 1000;

/** What whoever pays is told of the reasons of Razorpay. Of the others they learn that it did not go through. */
export const causes: Readonly<Record<string, Gateway.FailureCause>> = {
  adequate_funds_not_available_blocked: "funds",
  credit_limit_exceeded: "funds",
  funds_blocked_by_mandate: "funds",
  insufficient_funds: "funds",
  transaction_daily_limit_exceeded: "funds",
  transaction_limit_exceeded: "funds",
  card_expired: "expired",
  card_number_invalid: "details",
  incorrect_card_details: "details",
  incorrect_card_expiry_date: "details",
  incorrect_cardholder_name: "details",
  incorrect_cvv: "details",
  invalid_vpa: "details",
  authentication_failed: "unconfirmed",
  incorrect_atm_pin: "unconfirmed",
  incorrect_otp: "unconfirmed",
  incorrect_pin: "unconfirmed",
  invalid_otp: "unconfirmed",
  otp_attempts_exceeded: "unconfirmed",
  otp_expired: "unconfirmed",
  pin_attempts_exceeded: "unconfirmed",
  bank_not_enabled: "disallowed",
  card_network_not_enabled: "disallowed",
  card_not_enrolled: "disallowed",
  card_type_invalid: "disallowed",
  international_transaction_not_allowed: "disallowed",
  nature_of_debit_not_allowed: "disallowed",
  payment_method_not_enabled: "disallowed",
  transaction_not_allowed: "disallowed",
  upi_autopay_not_supported_on_psp: "disallowed",
  user_not_registered_for_netbanking: "disallowed",
  bank_account_invalid: "closed",
  debit_instrument_blocked: "closed",
  debit_instrument_inactive: "closed",
  mandate_not_active: "closed",
  payment_cancelled: "abandoned",
  payment_collect_request_expired: "abandoned",
  payment_session_expired: "abandoned",
  card_declined: "declined",
  debit_declined: "declined",
  payment_declined: "declined",
  payment_failed: "declined",
  payment_risk_check_failed: "declined",
};

const cardLabel = ({ last4, network }: NonNullable<Payment["card"]>) =>
  String.trim(`${network ?? ""} •••• ${last4 ?? ""}`);

/** What the customer paid with, if it is something that they know by a name of its own. */
export const methodOf = ({ card, method, vpa }: Payment): { readonly method?: string } => {
  if (card !== undefined && card !== null) return { method: cardLabel(card) };
  return method === "upi" ? { method: String.trim(`UPI ${vpa ?? ""}`) } : {};
};

/** How the holder knows what a token charges. A card ends in a month. */
export const describe = ({ bank, card, method, vpa }: Token): Omit<Gateway.Kept, "token"> => {
  if (card !== undefined && card !== null) {
    const month = `${card.expiry_year ?? ""}-${String.padStart(2, "0")(`${card.expiry_month ?? ""}`)}`;
    return { label: cardLabel(card), expires: Option.getOrNull(Schema.decodeOption(Gateway.Month)(month)) };
  }
  if (method !== "upi") return { label: bank ?? method, expires: null };
  const { handle, username } = vpa ?? {};
  const address = Array.join(Array.filter([username, handle], String.isString), "@");
  return { label: String.trim(`UPI ${address}`), expires: null };
};

/** Where a mandate stands, by which its bank lets it be charged or not. */
export const standingOf = ({ recurring, recurring_details: details }: Token) =>
  details?.status ?? (recurring === true ? "confirmed" : "none");

/** Whether the payer has given the money, whatever became of it since. */
export const isTaken = ({ captured, status }: Payment) => captured === true || status === "captured";

const states: Readonly<Record<string, Gateway.DisputeState>> = {
  open: "answer",
  under_review: "waits",
  won: "won",
  // A question about fraud that is settled before the bank demands the money. The payment stays.
  closed: "won",
  lost: "lost",
};

/**
 * What the titles say that Razorpay gives the reasons of the card networks and of UPI, whose numbers differ. The first
 * that fits counts.
 */
const disputeCauses: ReadonlyArray<readonly [RegExp, Gateway.DisputeCause]> = [
  [/goods.* not (?:received|provided)|services.* not (?:received|provided)/, "not_received"],
  [/not as described|misrepresentation|defective|counterfeit merchandise/, "not_as_described"],
  [/(?:credit|refund) not processed/, "not_refunded"],
  [/cancelled|cancellation/, "cancelled"],
  [/fraud|unauthori[sz]ed|not authori[sz]ed|no card ?(?:holder|member) authori[sz]ation/, "unauthorized"],
  [/not recogni[sz]e/, "unrecognized"],
  [/duplicate|paid by other means/, "duplicate"],
  [/incorrect (?:charge )?amount|exceeds authori[sz]ation amount/, "wrong_amount"],
];

const causeOf = ({ phase, reason_code: code, reason_description: description }: Dispute) => {
  const said = pipe(`${code} ${description ?? ""}`, String.replaceAll("_", " "), String.toLowerCase);
  const fitting = Array.findFirst(disputeCauses, ([words]) => words.test(said));
  return Option.match(fitting, {
    onNone: () => (phase === "fraud" ? "unauthorized" : undefined),
    onSome: ([, cause]) => cause,
  });
};

/** How a dispute stands. A status that Razorpay does not document tells nothing. */
export const disputed = (dispute: Dispute): ReadonlyArray<Gateway.Event> => {
  const state = states[dispute.status];
  if (state === undefined) return [];
  const { fee, reason_code: code, reason_description: description, respond_by: due } = dispute;
  return [
    {
      _tag: "Disputed",
      payment: dispute.payment_id,
      reference: dispute.id,
      amount: fromRazorpay(dispute),
      reason: description ?? code,
      cause: causeOf(dispute),
      state,
      dueBy: state === "answer" && typeof due === "number" ? DateTime.makeUnsafe(due * 1000) : null,
      fee: fee === undefined || fee === null || fee.reversed === true ? null : fromRazorpay(fee),
      takesBack: true,
    },
  ];
};

/** How a refund stands. One that fails gives its money back to the operator. */
export const refunded = (payment: string, refund: typeof Refund.Type): ReadonlyArray<Gateway.Event> => {
  const own = { payment, reference: refund.id };
  if (refund.status === "processed") return [{ _tag: "Refunded", ...own, amount: fromRazorpay(refund) }];
  return refund.status === "failed" ? [{ _tag: "RefundFailed", ...own, reason: refund.status }] : [];
};
