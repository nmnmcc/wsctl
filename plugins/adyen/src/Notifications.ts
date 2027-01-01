/**
 * What Adyen tells by itself, and how one knows that it was Adyen. There are
 * two kinds: the standard web hook tells of payments, refunds and disputes,
 * and that of tokens tells of what is kept. Each signs in its own way.
 */
import { Failure, type Gateway, Sameness } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, pipe, Redacted, Result, Schema, String } from "effect";
import { Mac } from "effect/crypto";
import { Base64, Hex } from "effect/encoding";

import { Amount, Name } from "./Client.ts";

/** What the standard web hook has to tell of, as the operator chooses it there. */
export const events = [
  "AUTHORISATION",
  "CANCELLATION",
  "CANCEL_OR_REFUND",
  "CAPTURE",
  "CAPTURE_FAILED",
  "REFUND",
  "REFUND_FAILED",
  "REFUNDED_REVERSED",
  "REQUEST_FOR_INFORMATION",
  "NOTIFICATION_OF_CHARGEBACK",
  "INFORMATION_SUPPLIED",
  "CHARGEBACK",
  "CHARGEBACK_REVERSED",
  "SECOND_CHARGEBACK",
  "PREARBITRATION_OPEN",
  "PREARBITRATION_ACCEPTED",
  "PREARBITRATION_DECLINED",
  "PREARBITRATION_ISSUER_WITHDRAWN",
  "PREARBITRATION_WON",
  "PREARBITRATION_LOST",
  "SCHEME_ARBITRATION",
  "SCHEME_ARBITRATION_WON",
  "SCHEME_ARBITRATION_LOST",
  "DISPUTE_DEFENSE_PERIOD_ENDED",
  "ISSUER_RESPONSE_TIMEFRAME_EXPIRED",
];

/** What that of tokens tells of. */
export const tokenEvents = [
  "recurring.token.created",
  "recurring.token.alreadyExisting",
  "recurring.token.updated",
  "recurring.token.disabled",
];

const Line = Schema.optionalKey(Schema.String);

/**
 * Something that happened to a payment. Adyen signs who and what it is about,
 * how much, and whether it went well. What stands beside that is not signed:
 * it only says more of it, such as until when a dispute can be answered.
 */
const Item = Schema.Struct({
  eventCode: Schema.String,
  /** `true` or `false`. */
  success: Schema.String,
  pspReference: Name,
  /** The payment that it was done to. */
  originalReference: Line,
  merchantAccountCode: Schema.String,
  /** What wsctl calls the payment or the refund. */
  merchantReference: Line,
  amount: Schema.optionalKey(Amount),
  eventDate: Line,
  reason: Line,
  additionalData: Schema.optionalKey(
    Schema.Struct({
      hmacSignature: Line,
      disputeStatus: Line,
      defendable: Line,
      defensePeriodEndsAt: Line,
      chargebackSchemeCode: Line,
      chargebackReasonCode: Line,
    }),
  ),
});
export type Item = typeof Item.Type;

const Standard = Schema.Struct({
  notificationItems: Schema.Array(Schema.Struct({ NotificationRequestItem: Item })),
});

/** Something that happened to what is kept of a shopper, who is called as wsctl has called them. */
const Token = Schema.Struct({
  type: Schema.String,
  data: Schema.Struct({
    merchantAccount: Schema.String,
    shopperReference: Schema.String,
    storedPaymentMethodId: Name,
  }),
});

export const Notice = Schema.Union([Standard, Token]);

/** What Adyen signs of an item: these of its fields, in this order, and nothing in place of one that is missing. */
const signedOf = ({ amount, ...item }: Item) =>
  Array.join(
    [
      item.pspReference,
      item.originalReference ?? "",
      item.merchantAccountCode,
      item.merchantReference ?? "",
      `${amount?.value ?? ""}`,
      amount?.currency ?? "",
      item.eventCode,
      item.success,
    ],
    ":",
  );

/** What was signed of a notification, each part with its signature. */
export const proofsOf = (notice: typeof Notice.Type, { body, headers }: Gateway.Notification) =>
  "data" in notice
    ? [{ text: body, signature: headers["hmacsignature"] ?? "" }]
    : Array.map(notice.notificationItems, ({ NotificationRequestItem: item }) => ({
        text: signedOf(item),
        signature: item.additionalData?.hmacSignature ?? "",
      }));

/**
 * The HMAC keys of the web hooks. Each of them can have one of its own, and
 * then they stand in the setting with a space between them.
 */
export const keysIn = (setting: Redacted.Redacted | undefined) =>
  pipe(
    String.split(setting === undefined ? "" : String.trim(Redacted.value(setting)), /\s+/),
    Array.filter(String.isNonEmpty),
    Effect.forEach((key) =>
      Result.match(Hex.decode(key), {
        onFailure: () => Failure.refused("An HMAC key of Adyen has only the digits 0 to 9 and the letters A to F."),
        onSuccess: Effect.succeed,
      }),
    ),
  );

const encoder = new TextEncoder();

/** Whether somebody who knows one of the keys has signed a text. */
export const isSigned = Effect.fnUntraced(function* (
  keys: ReadonlyArray<Uint8Array>,
  { signature, text }: { readonly text: string; readonly signature: string },
) {
  const shown = Result.getOrElse(Base64.decode(signature), () => new Uint8Array());
  const mac = yield* Mac.Mac;
  const right = yield* Effect.forEach(keys, (bytes) =>
    Effect.flatMap(Mac.key(Mac.hmacSha256, bytes), (key) => mac.sign(key, encoder.encode(text))),
  );
  return Array.some(right, (one) => Sameness.isSame(one, shown));
}, Effect.orDie);

/** What every notification of a kind says of its dispute, whatever its status. */
const states: Readonly<Record<string, Gateway.DisputeState>> = {
  INFORMATION_SUPPLIED: "waits",
  SECOND_CHARGEBACK: "lost",
  // Adyen answers these by itself, unless the operator has agreed on doing it.
  PREARBITRATION_OPEN: "answer",
  PREARBITRATION_ACCEPTED: "waits",
  PREARBITRATION_DECLINED: "waits",
  PREARBITRATION_WON: "won",
  PREARBITRATION_LOST: "lost",
  SCHEME_ARBITRATION: "waits",
  SCHEME_ARBITRATION_WON: "won",
  SCHEME_ARBITRATION_LOST: "lost",
  DISPUTE_DEFENSE_PERIOD_ENDED: "lost",
  ISSUER_RESPONSE_TIMEFRAME_EXPIRED: "won",
};

/**
 * Where a dispute stands after a notification, if it is about one. A bank that
 * only asks, or says that it will take the money back, can be answered. Once
 * the money is gone it still can, unless nobody can defend it, as with a debit.
 * Money that came back is not won until the bank has looked at the defence.
 * Adyen tells no status of disputes in Brazil.
 */
export const stateOf = ({ additionalData, eventCode }: Item): Gateway.DisputeState | undefined => {
  const { defendable, disputeStatus } = additionalData ?? {};
  const isOpen = disputeStatus === undefined ? defendable === "true" : disputeStatus === "Undefended";
  const canDefend = isOpen && defendable !== "false";
  switch (eventCode) {
    case "REQUEST_FOR_INFORMATION":
      return disputeStatus === undefined || disputeStatus === "Unresponded" ? "answer" : "waits";
    case "NOTIFICATION_OF_CHARGEBACK":
      return canDefend ? "answer" : "waits";
    case "CHARGEBACK":
      if (disputeStatus === "Pending") return "waits";
      return canDefend ? "answer" : "lost";
    case "CHARGEBACK_REVERSED":
    case "PREARBITRATION_ISSUER_WITHDRAWN":
      return disputeStatus === "Won" ? "won" : "waits";
    default:
      return states[eventCode];
  }
};

/**
 * The reasons of Visa, Mastercard and SEPA, as far as they say one thing. Other
 * networks use the same numbers for something else.
 */
const disputeCauses: Readonly<Record<string, Gateway.DisputeCause>> = {
  "visa 10.1": "unauthorized",
  "visa 10.2": "unauthorized",
  "visa 10.3": "unauthorized",
  "visa 10.4": "unauthorized",
  "visa 10.5": "unauthorized",
  "visa 12.5": "wrong_amount",
  "visa 12.6.1": "duplicate",
  "visa 12.6.2": "duplicate",
  "visa 13.1": "not_received",
  "visa 13.2": "cancelled",
  "visa 13.3": "not_as_described",
  "visa 13.4": "not_as_described",
  "visa 13.5": "not_as_described",
  "visa 13.6": "not_refunded",
  "visa 13.7": "cancelled",
  "mc 4831": "wrong_amount",
  "mc 4837": "unauthorized",
  "mc 4840": "unauthorized",
  "mc 4841": "cancelled",
  "mc 4855": "not_received",
  "mc 4860": "not_refunded",
  "mc 4863": "unrecognized",
  "mc 4870": "unauthorized",
  "mc 4871": "unauthorized",
  "sepadirectdebit AC01": "debit_returned",
  "sepadirectdebit AC04": "debit_returned",
  "sepadirectdebit AC06": "debit_returned",
  "sepadirectdebit AG01": "debit_returned",
  "sepadirectdebit AM04": "debit_returned",
  "sepadirectdebit DNOR": "debit_returned",
  "sepadirectdebit MD01": "unauthorized",
  "sepadirectdebit MD06": "debit_returned",
  "sepadirectdebit MS02": "debit_returned",
  "sepadirectdebit MS03": "debit_returned",
  "sepadirectdebit SL01": "debit_returned",
};

export const disputeCauseOf = ({ additionalData }: Item): Gateway.DisputeCause | undefined =>
  disputeCauses[`${additionalData?.chargebackSchemeCode ?? ""} ${additionalData?.chargebackReasonCode ?? ""}`];
