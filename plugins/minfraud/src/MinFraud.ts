/**
 * minFraud, a service of MaxMind that says how likely an order is a fraud.
 *
 * @see https://dev.maxmind.com/minfraud/api-documentation/requests/
 * @see https://dev.maxmind.com/minfraud/api-documentation/responses/
 */
import { Assessor, Domain, Failure, Http, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Option, Order, Redacted, Schema, Struct } from "effect";
import type { Digest } from "effect/crypto";
import { HttpClientRequest } from "effect/http";

import { domainOf, hashed } from "./Emails.ts";

const api = "https://minfraud.maxmind.com/minfraud/v2.0";

const Problem = Schema.Struct({ code: Schema.String, error: Schema.String });

const Answer = Schema.Struct({
  id: Schema.String,
  /** From 0.01 to 99. */
  risk_score: Schema.Finite,
  /** What the rules say of it that the operator has made there. */
  disposition: Schema.optional(
    Schema.Struct({
      action: Schema.optional(Schema.String),
      reason: Schema.optional(Schema.String),
      rule_label: Schema.optional(Schema.String),
    }),
  ),
  /** Not every one of the services has them. */
  risk_score_reasons: Schema.optional(
    Schema.Array(
      Schema.Struct({
        /** By how much they make the score higher. Below one, they make it lower. */
        multiplier: Schema.Finite,
        reasons: Schema.Array(Schema.Struct({ reason: Schema.String })),
      }),
    ),
  ),
});
type Answer = typeof Answer.Type;

/** Whoever is not let in will not be let in the next time either. An empty account can be filled. */
const notAnswered = Effect.fnUntraced(function* (answer: Http.Answer) {
  const { code, error } = yield* Http.json(Problem)(answer);
  const detail = `${error} (${code})`;
  return yield* answer.status === 402 ? Failure.unreachable(detail) : Failure.refused(detail);
});

/** What a rule of the operator at MaxMind has decided. One that is only tried decides nothing. */
const ruleIn = ({ disposition }: Answer) =>
  Option.map(
    Option.liftPredicate(
      disposition,
      (one) => one?.reason === "custom_rule" && one.action !== undefined && one.action !== "test",
    ),
    (one) => ({ isAgainst: one?.action !== "accept", label: one?.rule_label ?? "" }),
  );

/** What makes the score higher, those that do so most first. */
const reasonsIn = ({ risk_score_reasons: groups = [] }: Answer) => {
  const against = Array.filter(groups, ({ multiplier }) => multiplier > 1);
  const weighed = Array.sortWith(against, ({ multiplier }) => -multiplier, Order.Number);
  return Array.flatMap(weighed, ({ reasons }) => Array.map(reasons, Struct.get("reason")));
};

/** What is there of an address, as far as minFraud takes it. Regions have to be the codes of ISO 3166-2. */
const billing = ({ phone, where }: Assessor.Placed["customer"]) => {
  const { callingCode, national } = phone === null ? { callingCode: "", national: "" } : Domain.Phone.split(phone);
  const { area = "", country = "" } = where ?? {};
  const whole = where === null || where.lines === undefined ? null : where;
  const [address = "", address2 = ""] = whole?.lines ?? [];
  const known = {
    address,
    address_2: address2,
    city: whole?.locality ?? "",
    region: /^[A-Z\d]{1,4}$/.test(area) ? area : "",
    postal: whole?.postcode ?? "",
    country,
    phone_number: national,
    phone_country_code: callingCode,
  };
  return Struct.pick(
    known,
    Array.filter(Struct.keys(known), (key) => known[key] !== ""),
  );
};

export const minfraud = Assessor.make({
  settings: Schema.Struct({
    accountId: Setting.Line,
    licenseKey: Setting.Secret,
    service: Setting.Choice(["score", "insights", "factors"]),
    limit: Setting.Number.check(Schema.isBetween({ minimum: 1, maximum: 99 })),
  }),
  open: ({ accountId, licenseKey, limit, service }) =>
    Effect.gen(function* () {
      const { verifying } = yield* Http.Http;
      const hashing = yield* Effect.context<Digest.Digest>();
      const ask = (body: Schema.JsonObject) =>
        Http.exchange(
          verifying,
          HttpClientRequest.post(`${api}/${service}`).pipe(
            HttpClientRequest.basicAuth(accountId, Redacted.value(licenseKey)),
            HttpClientRequest.acceptJson,
            HttpClientRequest.bodyJsonUnsafe(body),
          ),
        );
      return {
        // It answers nothing to a question about nobody, but says before that whether it knows who asks.
        trial: Effect.gen(function* () {
          const answer = yield* ask({});
          yield* Http.isSuccess(answer) || answer.status === 400 ? Effect.void : notAnswered(answer);
        }),
        assess: Effect.fnUntraced(function* ({ customer, email, ip, number, placedAt, total }) {
          const hash = email === null ? null : yield* Effect.provide(hashed(email.address), hashing);
          const answer = yield* ask({
            ...(ip !== null && { device: { ip_address: ip } }),
            account: { user_id: customer.id },
            event: { transaction_id: number, time: DateTime.formatIso(placedAt), type: "purchase" },
            ...(email !== null && {
              email: { address: hash, domain: domainOf(email.address), was_verification_successful: email.isConfirmed },
            }),
            billing: billing(customer),
            order: {
              amount: Number(yield* Money.toDecimal(total, total.currency.decimals)),
              currency: total.currency.code,
            },
          });
          if (!Http.isSuccess(answer)) return yield* notAnswered(answer);
          const said = yield* Http.json(Answer)(answer);
          const rule = ruleIn(said);
          return {
            score: said.risk_score,
            reasons: [
              ...Array.filter(Option.toArray(Option.map(rule, Struct.get("label"))), (label) => label !== ""),
              ...reasonsIn(said),
            ],
            reference: said.id,
            isSuspicious: Option.match(rule, {
              onNone: () => said.risk_score >= limit,
              onSome: Struct.get("isAgainst"),
            }),
          };
        }),
      };
    }),
});
