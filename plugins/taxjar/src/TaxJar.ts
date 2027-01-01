/**
 * Sales taxes through TaxJar, which computes the tax of each document. What was charged is written down as it was, and
 * TaxJar calculates nothing anew by then.
 *
 * @see https://developers.taxjar.com/api/reference/
 */
import { Domain, Failure, Http, Money, Setting, TaxService } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, pipe, Schema, String, Struct } from "effect";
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
        line_items: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String, tax_collectable: Schema.Finite }))),
      }),
    ),
  }),
});

const Order = Schema.Struct({ order: Schema.Struct({ transaction_id: Schema.String, sales_tax: Schema.String }) });
const Refund = Schema.Struct({ refund: Schema.Struct({ transaction_id: Schema.String, sales_tax: Schema.String }) });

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

type Currency = TaxService.Trade["currency"];

/** An amount as TaxJar writes it, which knows no other currency. */
const inDollars = (amount: Money.Amount.Amount, currency: Currency) =>
  currency.code === "USD"
    ? Effect.map(Money.toDecimal({ amount, currency }, 2), (text) => Number(text))
    : Failure.refused("TaxJar takes documents in US dollars alone.");

const fromDollars = (dollars: string, { code, decimals }: Currency) =>
  Effect.map(Money.fromDecimal(dollars, code, decimals, "TaxJar"), ({ amount }) => amount);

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
        const signed = (amount: Money.Amount.Amount) => Effect.map(inDollars(amount, currency), (sum) => sign * sum);
        const sum = (part: "amount" | "tax") => signed(Amount.sumAll(Array.map(sold, (one) => one[part])));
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
            Effect.map(Effect.all([signed(amount), signed(tax)]), ([unitPrice, salesTax]) => ({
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
        const amount = yield* fromDollars(tax, currency);
        return { reference, tax: Amount.max(amount, Amount.negate(amount)) };
      });

      /** The tax on prices without it, in their order. */
      const taxed = Effect.fnUntraced(function* (
        { currency, from, sold, to }: TaxService.Question,
        prices: ReadonlyArray<Money.Amount.Amount>,
      ) {
        const { tax } = yield* pipe(
          HttpClientRequest.post("/taxes"),
          HttpClientRequest.bodyJsonUnsafe({
            ...placed("from", from),
            ...placed("to", to),
            shipping: 0,
            line_items: yield* Effect.forEach(Array.zip(sold, prices), ([{ code, kind }, price]) =>
              Effect.map(inDollars(price, currency), (unitPrice) => ({
                id: kind,
                quantity: 1,
                unit_price: unitPrice,
                ...codeOf(code, taxCode),
              })),
            ),
          }),
          send,
          Effect.flatMap(read(Taxed)),
        );
        const lines = tax.breakdown?.line_items ?? [];
        return yield* Effect.forEach(sold, ({ kind }) =>
          Option.match(
            Array.findFirst(lines, ({ id }) => id === kind),
            {
              onNone: () => (tax.has_nexus ? Failure.undocumented : Effect.succeed(Amount.zero)),
              onSome: ({ tax_collectable: due }) => fromDollars(due.toFixed(2), currency),
            },
          ),
        );
      });

      return {
        trial: Effect.asVoid(Effect.flatMap(send(HttpClientRequest.get("/nexus/regions")), read(Regions))),
        assess: Effect.fnUntraced(function* (question) {
          const prices = Array.map(question.sold, Struct.get("amount"));
          const onTop = yield* taxed(question, prices);
          if (!question.isIncluded) return { reference: "", taxes: onTop };
          // TaxJar computes what comes on top of a price alone. What that is on all of it says how much of it is the price.
          const before = Array.zipWith(prices, onTop, (price, tax) =>
            Amount.scale(price, price, Amount.sum(price, tax)),
          );
          return { reference: "", taxes: yield* taxed(question, before) };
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
