/** How Square is asked, and how it writes things down. */
import { Domain, Failure, Gateway, Http, Money } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Record, type Redacted, Schema, Stream } from "effect";
import { type HttpClient, HttpClientRequest } from "effect/http";

export const version = "2026-12-16";

/** What Square may leave out, or write down as nothing. */
export const absent = <S extends Schema.Constraint>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));

/** An amount in the smallest unit of its currency. */
export const Sum = Schema.Struct({ amount: Money.Amount.Amount, currency: Domain.CurrencyCode });
export type Sum = typeof Sum.Type;

/** Of the currencies that Square takes, only the yen has no smaller unit. */
const decimalsOf = (code: Domain.CurrencyCode) => (code === "JPY" ? 0 : 2);

export const toSquare = (money: Money.Money): Effect.Effect<Sum, Failure.ModuleError> =>
  Effect.map(Money.toUnits(money, decimalsOf(money.currency.code)), (amount) => ({
    amount,
    currency: money.currency.code,
  }));

export const fromSquare = ({ amount, currency }: Sum) => Money.fromUnits(amount, currency, decimalsOf(currency));

/** What Square says of something that went wrong: by a code, and mostly in a sentence. */
export const Trouble = Schema.Struct({ category: Schema.String, code: Schema.String, detail: absent(Schema.String) });
type Trouble = typeof Trouble.Type;

const Problem = Schema.Struct({ errors: Schema.NonEmptyArray(Trouble) });

/** The codes that whoever pays can do something about. */
const causes: Readonly<Record<string, Gateway.FailureCause>> = {
  INSUFFICIENT_FUNDS: "funds",
  TRANSACTION_LIMIT: "funds",
  CARD_EXPIRED: "expired",
  EXPIRATION_FAILURE: "expired",
  BAD_EXPIRATION: "details",
  INVALID_EXPIRATION: "details",
  INVALID_EXPIRATION_DATE: "details",
  INVALID_EXPIRATION_YEAR: "details",
  ADDRESS_VERIFICATION_FAILURE: "details",
  VERIFY_AVS_FAILURE: "details",
  INVALID_POSTAL_CODE: "details",
  CVV_FAILURE: "details",
  VERIFY_CVV_FAILURE: "details",
  INVALID_CARD: "details",
  INVALID_CARD_DATA: "details",
  PAN_FAILURE: "details",
  CARD_DECLINED_VERIFICATION_REQUIRED: "unconfirmed",
  CARD_NOT_SUPPORTED: "disallowed",
  CARDHOLDER_INSUFFICIENT_PERMISSIONS: "disallowed",
  UNSUPPORTED_CARD_BRAND: "disallowed",
  INVALID_ACCOUNT: "closed",
};

export const causeOf = ({ category, code }: Trouble): Gateway.FailureCause | undefined =>
  Option.getOrElse(Record.get(causes, code), () =>
    category === "PAYMENT_METHOD_ERROR" ? ("declined" as const) : undefined,
  );

/** What Square said, with its code for it, by which staff find in its documentation what to do. */
export const saidOf = ({ code, detail }: Trouble) => (detail ? `${code}: ${detail}` : code);

/** All that a list has. Square leaves out a list with nothing in it, and a cursor after the last page. */
export const allOf = <A, E, Page extends { readonly cursor?: string | null }>(
  pageAfter: (after: { readonly cursor?: string }) => Effect.Effect<Page, E>,
  entries: (page: Page) => ReadonlyArray<A> | null | undefined,
) =>
  Stream.paginate({}, (after: { readonly cursor?: string }) =>
    Effect.map(pageAfter(after), (page) => [
      entries(page) ?? [],
      Option.map(Option.fromNullishOr(page.cursor || null), (cursor) => ({ cursor })),
    ]),
  ).pipe(Stream.runCollect, Effect.map(Array.fromIterable));

export const connect = (client: HttpClient.HttpClient, base: string, accessToken: Redacted.Redacted) => {
  const send = (request: HttpClientRequest.HttpClientRequest) =>
    Http.exchange(
      client,
      request.pipe(
        HttpClientRequest.prependUrl(`${base}/v2`),
        HttpClientRequest.bearerToken(accessToken),
        HttpClientRequest.setHeader("Square-Version", version),
        HttpClientRequest.acceptJson,
      ),
    );

  const understood = Effect.fnUntraced(function* <S extends Schema.Constraint>(schema: S, answer: Http.Answer) {
    if (Http.isSuccess(answer)) return yield* Http.json(schema)(answer);
    if (answer.status === 401) return yield* Failure.refused("Square does not accept the access token.");
    const [trouble] = (yield* Http.json(Problem)(answer)).errors;
    // What was asked for with the same key before may have been done, so this is no refusal of it.
    if (trouble.code === "IDEMPOTENCY_KEY_REUSED") return yield* Failure.unreachable(saidOf(trouble));
    return yield* trouble.category === "PAYMENT_METHOD_ERROR"
      ? Failure.refused(saidOf(trouble), causeOf(trouble))
      : Gateway.failure(answer.status, saidOf(trouble));
  });

  const ask = Effect.fn("Square.ask")(function* <S extends Schema.Constraint>(
    schema: S,
    request: HttpClientRequest.HttpClientRequest,
  ) {
    return yield* understood(schema, yield* send(request));
  });

  /** The same for something that need not be there. */
  const find = Effect.fn("Square.find")(function* <S extends Schema.Constraint>(
    schema: S,
    request: HttpClientRequest.HttpClientRequest,
  ) {
    const answer = yield* send(request);
    return answer.status === 404 ? Option.none() : Option.some(yield* understood(schema, answer));
  });

  const get = <S extends Schema.Constraint>(
    schema: S,
    path: string,
    parameters: Readonly<Record<string, string>> = {},
  ) => ask(schema, HttpClientRequest.get(path, { urlParams: parameters }));

  const post = <S extends Schema.Constraint>(schema: S, path: string, body: object) =>
    ask(schema, HttpClientRequest.post(path).pipe(HttpClientRequest.bodyJsonUnsafe(body)));

  const put = <S extends Schema.Constraint>(schema: S, path: string, body: object) =>
    ask(schema, HttpClientRequest.put(path).pipe(HttpClientRequest.bodyJsonUnsafe(body)));

  const remove = (path: string) => ask(Schema.Struct({}), HttpClientRequest.delete(path));

  return { ask, find, get, post, put, remove };
};
