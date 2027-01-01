/** How the plugin speaks with the APIs of Adyen, and how Adyen counts money. */
import { Domain, Failure, Gateway, Http, Money } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Redacted, Schema } from "effect";
import { type HttpClient, HttpClientRequest } from "effect/http";

/** The names of Adyen for payments, cards, disputes and web hooks. They become parts of addresses. */
export const Name = Schema.String.check(Schema.isPattern(/^[\w-]{1,128}$/));

/**
 * Where Adyen has other decimals than ISO 4217. The table in its
 * documentation counts, and not the standard.
 */
const exceptions: Readonly<Record<string, number>> = { CLP: 2, CVE: 0, IDR: 0, ISK: 2 };

const decimalsOf = (code: Domain.CurrencyCode): number => exceptions[code] ?? Money.usualDecimals(code);

/** Money as Adyen writes it: a whole number of what it takes for the smallest unit. */
export const Amount = Schema.Struct({ currency: Domain.CurrencyCode, value: Money.Amount.Amount });

export const toAdyen = (money: Money.Money) =>
  Effect.map(Money.toUnits(money, decimalsOf(money.currency.code)), (value) => ({
    currency: money.currency.code,
    value,
  }));

export const fromAdyen = ({ currency, value }: typeof Amount.Type): Money.Money =>
  Money.fromUnits(value, currency, decimalsOf(currency));

/** What Adyen says when it does not do something. The APIs for payments have a message, the one for settings a detail. */
const Problem = Schema.Struct({
  message: Schema.optionalKey(Schema.String),
  detail: Schema.optionalKey(Schema.String),
  errorCode: Schema.optionalKey(Schema.String),
  errorType: Schema.optionalKey(Schema.String),
});

/** Adyen cannot look whether it knows the request, or it is still at it. */
const passing = ["703", "704"];

/** What does not pass by itself, whatever the status says: Adyen answers some wrong settings with 500. */
const lasting = ["configuration", "validation"];

const failed = Effect.fnUntraced(function* (answer: Http.Answer) {
  if (answer.status === 401) return yield* Failure.refused("Adyen does not accept the API key.");
  const { detail, errorCode = "", errorType = "", message } = yield* Http.json(Problem)(answer);
  const said = `${message ?? detail ?? "Adyen does not say why."} (${errorCode === "" ? answer.status : errorCode})`;
  if (answer.headers["transient-error"] === "true" || Array.contains(passing, errorCode))
    return yield* Failure.unreachable(said);
  return yield* Array.contains(lasting, errorType) ? Failure.refused(said) : Gateway.failure(answer.status, said);
});

export const understood =
  <S extends Schema.Constraint>(schema: S) =>
  (answer: Http.Answer) =>
    Http.isSuccess(answer) ? Http.json(schema)(answer) : failed(answer);

/** For what is only done, whose answer has nothing in it. */
export const done = (answer: Http.Answer) => (Http.isSuccess(answer) ? Effect.void : failed(answer));

/** The addresses of the account. Live payments have one of their own for each company, which begins with the prefix. */
const basesOf = (prefix: string) => {
  const system = prefix === "" ? "test" : "live";
  return {
    checkout:
      prefix === ""
        ? "https://checkout-test.adyen.com/v72"
        : `https://${prefix}-checkout-live.adyenpayments.com/checkout/v72`,
    disputes: `https://ca-${system}.adyen.com/ca/services/DisputeService/v30`,
    management: `https://management-${system}.adyen.com/v3`,
  };
};

type Parameters = Readonly<Record<string, number | string>>;

/** The requests to one account of Adyen. */
export const connect = (client: HttpClient.HttpClient, apiKey: Redacted.Redacted, prefix: string) => {
  const bases = basesOf(prefix);
  type Base = keyof typeof bases;

  const send = (request: HttpClientRequest.HttpClientRequest) =>
    Http.exchange(
      client,
      request.pipe(HttpClientRequest.setHeader("x-api-key", Redacted.value(apiKey)), HttpClientRequest.acceptJson),
    );

  return {
    get: (base: Base, path: string, parameters: Parameters = {}) =>
      send(HttpClientRequest.get(`${bases[base]}${path}`, { urlParams: parameters })),

    /** Adyen answers a request with the key of an earlier one as it answered that, for a week at least. */
    post: (base: Base, path: string, body: object, key: string | null = null) =>
      send(
        HttpClientRequest.post(`${bases[base]}${path}`, {
          headers: key === null ? {} : { "idempotency-key": key },
        }).pipe(HttpClientRequest.bodyJsonUnsafe(body)),
      ),

    remove: (base: Base, path: string, parameters: Parameters = {}) =>
      send(HttpClientRequest.delete(`${bases[base]}${path}`, { urlParams: parameters })),
  };
};
