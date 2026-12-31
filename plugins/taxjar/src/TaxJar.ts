/**
 * Sales taxes through TaxJar. It takes what was charged as it was, and calculates nothing anew.
 *
 * @see https://developers.taxjar.com/api/reference/
 */
import { Domain, Failure, Http, Money, Setting, TaxService } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, pipe, Schema, String } from "effect";
import { HttpClientRequest } from "effect/http";

const { Amount } = Money;

const live = "https://api.taxjar.com/v2";
const test = "https://api.sandbox.taxjar.com/v2";

/** The version that refuses a product tax code that it does not know. An older one takes it for goods. */
const version = "2022-01-24";

const Problem = Schema.Struct({ error: Schema.optional(Schema.String), detail: Schema.optional(Schema.String) });

const Regions = Schema.Struct({ regions: Schema.Array(Schema.Json) });

/** The tax on lines. Where the operator has no duty, there is no breakdown, and no tax. */
const Taxed = Schema.Struct({
  tax: Schema.Struct({
    has_nexus: Schema.Boolean,
    breakdown: Schema.optional(
      Schema.Struct({
        line_items: Schema.optional(
          Schema.Array(
            Schema.Struct({ id: Schema.String, taxable_amount: Schema.Finite, combined_tax_rate: Schema.Finite }),
          ),
        ),
      }),
    ),
  }),
});

const Order = Schema.Struct({ order: Schema.Struct({ transaction_id: Schema.String, sales_tax: Schema.String }) });
const Refund = Schema.Struct({ refund: Schema.Struct({ transaction_id: Schema.String, sales_tax: Schema.String }) });

/** A price of which the rate is asked. */
const price = 1000;

/** TaxJar reads letters, digits, hyphens and underscores in the number of a document, so other signs are spelt. */
const idOf = (number: string) =>
  Array.join(
    Array.map(Array.fromIterable(number), (sign) =>
      /[\w-]/u.test(sign) ? sign : `_${Option.getOrElse(String.codePointAt(sign, 0), () => 0).toString(16)}`,
    ),
    "",
  );

const placed = (way: "from" | "to", { area, country, lines, locality, postcode }: Domain.Address) => ({
  [`${way}_country`]: country,
  [`${way}_zip`]: postcode,
  [`${way}_state`]: area,
  [`${way}_city`]: locality,
  [`${way}_street`]: Array.join(lines, ", "),
});

const explained = Effect.fnUntraced(function* (answer: Http.Answer) {
  if (answer.status === 401) return yield* Failure.refused("TaxJar does not accept the API token.");
  const { detail, error } = yield* Http.json(Problem)(answer).pipe(
    Effect.orElseSucceed((): typeof Problem.Type => ({})),
  );
  const told = detail ?? error ?? `The answer has the status ${answer.status}.`;
  return yield* answer.status === 429 || answer.status >= 500 ? Failure.unreachable(told) : Failure.refused(told);
});

const read =
  <S extends Schema.Constraint>(schema: S) =>
  (answer: Http.Answer) =>
    Http.isSuccess(answer) ? Http.json(schema)(answer) : explained(answer);

/** The code of something, or the usual one if the operator has said none. TaxJar has none for what nobody taxes. */
const codeOf = (code: string | null, usual: string) => {
  const own = code === "" ? usual : code;
  return own === null || own === "" ? {} : { product_tax_code: own };
};

export const taxjar = TaxService.make({
  settings: Schema.Struct({ token: Setting.Secret, taxCode: Setting.OptionalLine, sandbox: Setting.Flag }),
  countries: [Domain.CountryCode.make("US")],
  open: ({ sandbox, taxCode, token }) =>
    Effect.gen(function* () {
      const { verifying } = yield* Http.Http;
      const send = (request: HttpClientRequest.HttpClientRequest) =>
        Http.exchange(
          verifying,
          request.pipe(
            HttpClientRequest.prependUrl(sandbox ? test : live),
            HttpClientRequest.bearerToken(token),
            HttpClientRequest.acceptJson,
            HttpClientRequest.setHeader("x-api-version", version),
          ),
        );

      /** Writes down a document, or what has changed of it if TaxJar has its number already. */
      const write = Effect.fnUntraced(function* <S extends Schema.Constraint>(
        path: "/transactions/orders" | "/transactions/refunds",
        schema: S,
        sale: TaxService.Sale,
        sign: 1 | -1,
        more: Readonly<Record<string, string>>,
      ) {
        const { countsOn, currency, from, isExempt, number, sold, to } = sale;
        if (currency.code !== "USD") return yield* Failure.refused("TaxJar takes documents in US dollars alone.");
        const inDollars = (amount: Money.Amount.Amount) =>
          Effect.map(Money.toDecimal({ amount, currency }, 2), (text) => sign * Number(text));
        const sum = (part: "amount" | "tax") => inDollars(Amount.sumAll(Array.map(sold, (one) => one[part])));
        const id = idOf(number);
        const body = {
          transaction_id: id,
          transaction_date: countsOn,
          ...more,
          ...placed("from", from),
          ...placed("to", to),
          ...(isExempt && { exemption_type: "other" }),
          amount: yield* sum("amount"),
          shipping: 0,
          sales_tax: yield* sum("tax"),
          line_items: yield* Effect.forEach(sold, ({ amount, code, kind, tax }) =>
            Effect.map(Effect.all([inDollars(amount), inDollars(tax)]), ([unitPrice, salesTax]) => ({
              id: kind,
              quantity: 1,
              unit_price: unitPrice,
              sales_tax: salesTax,
              ...codeOf(code, taxCode),
            })),
          ),
        };
        const first = yield* send(HttpClientRequest.post(path).pipe(HttpClientRequest.bodyJsonUnsafe(body)));
        const answer =
          first.status === 422
            ? yield* send(HttpClientRequest.put(`${path}/${id}`).pipe(HttpClientRequest.bodyJsonUnsafe(body)))
            : first;
        return yield* read(schema)(answer);
      });

      const recorded = Effect.fnUntraced(function* (
        { currency }: TaxService.Sale,
        { sales_tax: tax, transaction_id: reference }: typeof Order.Type.order,
      ) {
        const { amount } = yield* Money.fromDecimal(tax, currency.code, currency.decimals, "TaxJar");
        return { reference, tax: Amount.max(amount, Amount.negate(amount)) };
      });

      return {
        trial: Effect.asVoid(Effect.flatMap(send(HttpClientRequest.get("/nexus/regions")), read(Regions))),
        rates: Effect.fnUntraced(function* ({ from, to }, codes) {
          const { tax } = yield* pipe(
            HttpClientRequest.post("/taxes"),
            HttpClientRequest.bodyJsonUnsafe({
              ...placed("from", from),
              ...placed("to", to),
              shipping: 0,
              line_items: Array.map(codes, (code, at) => ({
                id: `${at}`,
                quantity: 1,
                unit_price: price,
                ...codeOf(code, taxCode),
              })),
            }),
            send,
            Effect.flatMap(read(Taxed)),
          );
          const lines = tax.breakdown?.line_items ?? [];
          return yield* Effect.forEach(codes, (_, at) =>
            Option.match(
              Array.findFirst(lines, ({ id }) => id === `${at}`),
              {
                onNone: () => (tax.has_nexus ? Failure.undocumented : TaxService.rateOf(0)),
                onSome: ({ combined_tax_rate: rate, taxable_amount: taxable }) =>
                  TaxService.rateOf((100 * rate * taxable) / price),
              },
            ),
          );
        }),
        sold: (sale) =>
          Effect.flatMap(write("/transactions/orders", Order, sale, 1, {}), ({ order }) => recorded(sale, order)),
        returned: (note, { reference }) =>
          Effect.flatMap(
            write("/transactions/refunds", Refund, note, -1, { transaction_reference_id: reference }),
            ({ refund }) => recorded(note, refund),
          ),
      };
    }),
});
