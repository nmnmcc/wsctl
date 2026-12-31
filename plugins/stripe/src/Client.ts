/** What the payments and the taxes at Stripe have in common: how it is asked, and how it writes things down. */
import { Domain, Failure, Gateway, Http } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  Effect,
  Option,
  Predicate,
  Record,
  type Redacted,
  Schema,
  SchemaTransformation,
  String,
  Struct,
} from "effect";
import { type Headers, type HttpClient, HttpClientRequest, type UrlParams } from "effect/http";

const base = "https://api.stripe.com/v1";
const fileBase = "https://files.stripe.com/v1";
export const version = "2026-12-16.endive";

/** Stripe writes currencies in lower case. */
export const Currency = Schema.String.pipe(
  Schema.decodeTo(
    Domain.CurrencyCode,
    SchemaTransformation.transform({ decode: String.toUpperCase, encode: String.toLowerCase }),
  ),
);

export const listOf = <S extends Schema.Constraint>(item: S) => Schema.Struct({ data: Schema.Array(item) });

/** What Stripe says of something that went wrong: in a sentence, and by a code, which banks make more precise. */
export const Trouble = Schema.Struct({
  message: Schema.optionalKey(Schema.NullOr(Schema.String)),
  code: Schema.optionalKey(Schema.NullOr(Schema.String)),
  decline_code: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const Problem = Schema.Struct({ error: Schema.Struct({ type: Schema.String, ...Trouble.fields }) });

/**
 * The codes that whoever pays can do something about. A card that was lost, stolen or used by a thief is just declined,
 * as Stripe wants it: whoever holds it shall not learn that anybody knows.
 */
const causes: Readonly<Record<string, Gateway.FailureCause>> = {
  insufficient_funds: "funds",
  card_velocity_exceeded: "funds",
  withdrawal_count_limit_exceeded: "funds",
  expired_card: "expired",
  incorrect_number: "details",
  invalid_number: "details",
  incorrect_cvc: "details",
  invalid_cvc: "details",
  invalid_expiry_month: "details",
  invalid_expiry_year: "details",
  incorrect_zip: "details",
  incorrect_address: "details",
  authentication_required: "unconfirmed",
  payment_intent_authentication_failure: "unconfirmed",
  card_not_supported: "disallowed",
  currency_not_supported: "disallowed",
  not_permitted: "disallowed",
  service_not_allowed: "disallowed",
  transaction_not_allowed: "disallowed",
  account_closed: "closed",
  bank_account_restricted: "closed",
  debit_not_authorized: "closed",
  invalid_account: "closed",
  no_account: "closed",
};

export const causeOf = ({ code, decline_code: declined }: typeof Trouble.Type) =>
  Option.getOrElse(
    Array.findFirst([declined ?? "", code ?? ""], (one) => Record.get(causes, one)),
    () => (Predicate.isNullish(code) ? undefined : ("declined" as const)),
  );

/** What Stripe said, with its code for it, by which staff find in its documentation what to do. */
export const saidOf = ({ code, decline_code: declined, message }: typeof Trouble.Type, otherwise: string) => {
  const named = declined ?? code ?? "";
  const words = message ?? otherwise;
  return named === "" ? words : `${named}: ${words}`;
};

/** An address as Stripe writes it, which has no place for a district or a sorting code. Parts that are empty are left out. */
export const addressOf = ({
  area,
  country,
  district,
  lines: [first = "", ...rest],
  locality,
  postcode,
}: Domain.Address) =>
  Record.filter(
    {
      line1: first,
      line2: Array.join(Array.filter([...rest, district], String.isNonEmpty), ", "),
      city: locality,
      state: area,
      postal_code: postcode,
      country,
    },
    String.isNonEmpty,
  );

export const connect = (client: HttpClient.HttpClient, secretKey: Redacted.Redacted) => {
  const ask = Effect.fn("Stripe.ask")(function* <S extends Schema.Constraint>(
    schema: S,
    request: HttpClientRequest.HttpClientRequest,
  ) {
    const answer = yield* Http.exchange(
      client,
      request.pipe(HttpClientRequest.bearerToken(secretKey), HttpClientRequest.setHeader("Stripe-Version", version)),
    );
    if (Http.isSuccess(answer)) return yield* Http.json(schema)(answer);
    // The words of Stripe would repeat a part of the key.
    if (answer.status === 401) return yield* Failure.refused("Stripe does not accept the secret key.");
    const { error } = yield* Http.json(Problem)(answer);
    return yield* error.type === "card_error"
      ? Failure.refused(saidOf(error, error.type), causeOf(error))
      : Gateway.failure(answer.status, error.message ?? error.type);
  });

  const get = <S extends Schema.Constraint>(schema: S, path: string, parameters: UrlParams.Input = {}) =>
    ask(schema, HttpClientRequest.get(`${base}${path}`, { urlParams: parameters }));

  const post = <S extends Schema.Constraint>(
    schema: S,
    path: string,
    parameters: UrlParams.Input,
    headers: Headers.Input = {},
  ) =>
    ask(
      schema,
      HttpClientRequest.post(`${base}${path}`, { headers }).pipe(HttpClientRequest.bodyUrlParams(parameters)),
    );

  const remove = (path: string) =>
    ask(Schema.Struct({ deleted: Schema.Boolean }), HttpClientRequest.delete(`${base}${path}`));

  /** Brings a file to Stripe, and answers what it is called there. It can be used once. */
  const upload = ({ content, name, type }: Pick<Gateway.EvidenceFile, "content" | "name" | "type">, purpose: string) =>
    Effect.map(
      ask(
        Schema.Struct({ id: Schema.String }),
        HttpClientRequest.post(`${fileBase}/files`).pipe(
          HttpClientRequest.bodyFormDataRecord({ purpose, file: new File([content], name, { type }) }),
        ),
      ),
      Struct.get("id"),
    );

  return { get, post, remove, upload };
};

/**
 * Stripe does once what it is asked to with the same key, but forgets the key
 * after a day. So what must not happen twice is looked for first, and the key
 * is for requests that come at almost the same time.
 */
export const once = (key: string) => ({ "Idempotency-Key": key });
