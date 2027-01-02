/**
 * FraudLabs Pro, a service that looks at an order by the rules which the operator has made there, and says what becomes of it.
 *
 * @see https://www.fraudlabspro.com/developer/api/screen-order
 * @see https://www.fraudlabspro.com/developer/reference/error-codes
 */
import { Assessor, type Domain, Failure, Http, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, pipe, Redacted, Schema, String, Struct } from "effect";
import { Digest } from "effect/crypto";
import { HttpClientRequest } from "effect/http";

const api = "https://api.fraudlabspro.com/v2/order/screen";

const Problem = Schema.Struct({
  error: Schema.Struct({ error_code: Schema.Finite, error_message: Schema.String }),
});

/** What the codes of its errors say of the key: that it is none, that it has run out, and that nothing is paid for any more. */
const noKey = 10_001;
const oldKey = 10_006;
const noCredit = 10_007;

const Answer = Schema.Struct({
  fraudlabspro_id: Schema.String,
  /** From 1 to 100. */
  fraudlabspro_score: Schema.Finite,
  /** What the rules have decided. */
  fraudlabspro_status: Schema.Literals(["APPROVE", "REVIEW", "REJECT"]),
  /** Those that were met. Only some plans say them, and what the others say instead is written nowhere. */
  fraudlabspro_rules: Schema.optional(Schema.Unknown),
});
const areRules = Schema.is(Schema.Array(Schema.String));

const problemIn = (answer: Http.Answer) => Effect.map(Http.json(Problem)(answer), Struct.get("error"));
type Problem = Effect.Success<ReturnType<typeof problemIn>>;

const isAboutKey = ({ error_code: code }: Problem) => code === noKey || code === oldKey || code === noCredit;

/** Whoever is not let in will not be let in the next time either. An account can be filled. */
const notAnswered = ({ error_code: code, error_message: message }: Problem) => {
  const detail = `${message} (${code})`;
  return code === noCredit ? Failure.unreachable(detail) : Failure.refused(detail);
};

/** The longest number of an order that it takes. */
const longestNumber = 15;

const encoder = new TextEncoder();
const hashed = Effect.fnUntraced(function* (address: Domain.Email) {
  const digest = yield* Digest.Digest;
  return yield* digest.digestHex(Digest.sha256, encoder.encode(String.toLowerCase(address)));
});

/** What is there of an address. It knows the codes of states only for two countries. */
const billing = ({ phone, where }: Assessor.Placed["customer"]) => {
  const { area = "", country = "" } = where ?? {};
  const whole = where === null || where.lines === undefined ? null : where;
  return {
    bill_addr: Array.join(whole?.lines ?? [], ", "),
    bill_city: whole?.locality ?? "",
    bill_state: country === "US" || country === "CA" ? area : "",
    bill_zip_code: whole?.postcode ?? "",
    bill_country: country,
    user_phone: phone ?? "",
  };
};

export const fraudlabspro = Assessor.make({
  settings: Schema.Struct({ apiKey: Setting.Secret }),
  open: ({ apiKey }) =>
    Effect.gen(function* () {
      const { verifying } = yield* Http.Http;
      const hashing = yield* Effect.context<Digest.Digest>();
      const ask = (told: Readonly<Record<string, string>>) =>
        Http.exchange(
          verifying,
          HttpClientRequest.post(api).pipe(
            HttpClientRequest.acceptJson,
            HttpClientRequest.bodyUrlParams({ key: Redacted.value(apiKey), format: "json", ...told }),
          ),
        );
      return {
        // It answers nothing to a question without an address, but says whether it knows who asks.
        trial: Effect.gen(function* () {
          const answer = yield* ask({});
          const problem = Http.isSuccess(answer) ? null : yield* problemIn(answer);
          yield* problem !== null && isAboutKey(problem) ? notAnswered(problem) : Effect.void;
        }),
        assess: Effect.fnUntraced(function* ({ customer, email, ip, number, total }) {
          if (ip === null) return yield* Failure.refused("The IP address of the order is not known.");
          const told = {
            ip,
            ...(number.length <= longestNumber && { user_order_id: number }),
            amount: yield* Money.toDecimal(total, total.currency.decimals),
            currency: total.currency.code,
            ...billing(customer),
            ...(email !== null && {
              email_hash: yield* Effect.provide(hashed(email.address), hashing),
              email_domain: pipe(email.address, String.split("@"), Array.lastNonEmpty, String.toLowerCase),
            }),
          };
          const answer = yield* ask(
            Struct.pick(
              told,
              Array.filter(Struct.keys(told), (key) => told[key] !== ""),
            ),
          );
          if (!Http.isSuccess(answer)) return yield* notAnswered(yield* problemIn(answer));
          const said = yield* Http.json(Answer)(answer);
          return {
            score: said.fraudlabspro_score,
            reasons: areRules(said.fraudlabspro_rules) ? said.fraudlabspro_rules : [],
            reference: said.fraudlabspro_id,
            isSuspicious: said.fraudlabspro_status !== "APPROVE",
          };
        }),
      };
    }),
});
