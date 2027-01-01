/**
 * Sales taxes through Avalara AvaTax, which computes the tax of each document. What was charged is written down as it was,
 * and Avalara keeps beside it what it would charge by then. A credit note is taxed as on the day of its invoice, which is
 * how Avalara wants returns.
 *
 * @see https://developer.avalara.com/api-reference/avatax/rest/v2/
 */
import { Domain, Failure, Http, Money, Setting, TaxService } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, pipe, Schema } from "effect";
import { HttpClientRequest } from "effect/http";

const { Amount } = Money;

const live = "https://rest.avatax.com/api/v2";
const test = "https://sandbox-rest.avatax.com/api/v2";

const Problem = Schema.Struct({
  error: Schema.Struct({
    message: Schema.String,
    details: Schema.optional(Schema.Array(Schema.Struct({ description: Schema.optional(Schema.String) }))),
  }),
});

const Companies = Schema.Struct({
  value: Schema.Array(Schema.Struct({ companyCode: Schema.NullOr(Schema.String) })),
});

const Document = Schema.Struct({ code: Schema.String, totalTax: Schema.Finite });

/** The tax on each line, with all that is a sum for each piece. */
const Order = Schema.Struct({
  lines: Schema.Array(Schema.Struct({ lineNumber: Schema.String, tax: Schema.Finite })),
});

/** What nobody taxes, by the code that Avalara has for it. */
const untaxed = "NT";

/** Avalara wants a name for everybody, also for somebody who only looks at a cart. */
const visitor = "visitor";

/** The code of something, or the usual one if the operator has said none. */
const codeOf = (code: string | null, usual: string): string => {
  if (code === null) return untaxed;
  return code === "" ? usual : code;
};

const addressOf = ({ area, country, lines, locality, postcode }: Domain.Address) => {
  const [line1 = "", line2 = "", ...rest] = lines;
  return { line1, line2, line3: Array.join(rest, ", "), city: locality, region: area, postalCode: postcode, country };
};

/** Between whom something is sold. What decides in most states is where it goes, and in some where the bill goes. */
const between = ({ from, to }: TaxService.Trade) => ({
  addresses: { shipFrom: addressOf(from), shipTo: addressOf(to), billTo: addressOf(to) },
});

type Currency = TaxService.Trade["currency"];

/** An amount as Avalara writes it. */
const decimalOf = (amount: Money.Amount.Amount, currency: Currency) =>
  Effect.map(Money.toDecimal({ amount, currency }, currency.decimals), (text) => Number(text));

const amountOf = (decimal: number, { code, decimals }: Currency) =>
  Effect.map(Money.fromDecimal(decimal.toFixed(decimals), code, decimals, "Avalara"), ({ amount }) => amount);

const explained = Effect.fnUntraced(function* (answer: Http.Answer) {
  if (answer.status === 401) return yield* Failure.refused("Avalara does not accept the account and the license key.");
  const told = yield* Http.json(Problem)(answer).pipe(
    Effect.map(({ error: { details = [], message } }) =>
      Array.join(Array.dedupe([message, ...Array.map(details, ({ description = "" }) => description)]), " "),
    ),
    Effect.orElseSucceed(() => `The answer has the status ${answer.status}.`),
  );
  return yield* answer.status === 429 || answer.status >= 500 ? Failure.unreachable(told) : Failure.refused(told);
});

export const avalara = TaxService.make({
  settings: Schema.Struct({
    accountId: Setting.Line,
    licenseKey: Setting.Secret,
    companyCode: Setting.Line,
    taxCode: Setting.Line,
    sandbox: Setting.Flag,
  }),
  countries: [Domain.CountryCode.make("US")],
  open: ({ accountId, companyCode, sandbox, licenseKey, taxCode }) =>
    Effect.gen(function* () {
      const { verifying } = yield* Http.Http;
      const ask = <S extends Schema.Constraint>(schema: S, request: HttpClientRequest.HttpClientRequest) =>
        pipe(
          Http.exchange(
            verifying,
            request.pipe(
              HttpClientRequest.prependUrl(sandbox ? test : live),
              HttpClientRequest.basicAuth(accountId, licenseKey),
              HttpClientRequest.acceptJson,
              HttpClientRequest.setHeader("X-Avalara-Client", "wsctl; 1; wsctl; 1; wsctl"),
            ),
          ),
          Effect.flatMap((answer) => (Http.isSuccess(answer) ? Http.json(schema)(answer) : explained(answer))),
        );

      /** Writes down a document, or once more what is there under its number. */
      const write = Effect.fnUntraced(function* (
        sale: TaxService.Sale,
        sign: 1 | -1,
        more: object,
        taxed: (tax: number) => object,
      ) {
        const { countsOn, currency, customer, isExempt, number } = sale;
        const lines = yield* Effect.forEach(sale.sold, ({ amount, code, kind, tax }) =>
          Effect.map(Effect.all([decimalOf(amount, currency), decimalOf(tax, currency)]), ([net, charged]) => ({
            number: kind,
            quantity: 1,
            amount: sign * net,
            taxCode: codeOf(code, taxCode),
            ...taxed(charged),
          })),
        );
        const { code, totalTax } = yield* ask(
          Document,
          HttpClientRequest.post("/transactions/createoradjust").pipe(
            HttpClientRequest.bodyJsonUnsafe({
              adjustmentReason: "Other",
              adjustmentDescription: "Told again, as an answer was lost",
              createTransactionModel: {
                companyCode,
                ...between(sale),
                ...more,
                code: number,
                date: countsOn,
                customerCode: customer,
                currencyCode: currency.code,
                commit: true,
                ...(isExempt && { exemptionNo: "EXEMPT" }),
                lines,
              },
            }),
          ),
        );
        const amount = yield* amountOf(totalTax, currency);
        return { reference: code, tax: Amount.max(amount, Amount.negate(amount)) };
      });

      return {
        trial: Effect.flatMap(ask(Companies, HttpClientRequest.get("/companies")), ({ value }) =>
          Array.some(value, (company) => company.companyCode === companyCode)
            ? Effect.void
            : Failure.refused(`There is no company with the code ${companyCode} at Avalara.`),
        ),
        assess: Effect.fnUntraced(function* (question) {
          const { currency, customer, isIncluded, on, sold } = question;
          const { lines } = yield* ask(
            Order,
            // An order is computed and not kept.
            HttpClientRequest.post("/transactions/create").pipe(
              HttpClientRequest.setUrlParam("$include", "Lines"),
              HttpClientRequest.bodyJsonUnsafe({
                companyCode,
                ...between(question),
                type: "SalesOrder",
                date: on,
                customerCode: customer ?? visitor,
                currencyCode: currency.code,
                lines: yield* Effect.forEach(sold, ({ amount, code, kind }) =>
                  Effect.map(decimalOf(amount, currency), (price) => ({
                    number: kind,
                    quantity: 1,
                    amount: price,
                    taxCode: codeOf(code, taxCode),
                    taxIncluded: isIncluded,
                  })),
                ),
              }),
            ),
          );
          const taxes = yield* Effect.forEach(sold, ({ kind }) =>
            Option.match(
              Array.findFirst(lines, ({ lineNumber }) => lineNumber === kind),
              { onNone: () => Failure.undocumented, onSome: ({ tax }) => amountOf(tax, currency) },
            ),
          );
          return { reference: "", taxes };
        }),
        sold: (sale) =>
          write(sale, 1, { type: "SalesInvoice" }, (taxAmount) => ({
            taxOverride: { type: "TaxAmount", taxAmount, reason: "Charged by wsctl" },
          })),
        returned: (note, { number, on }) =>
          write(
            note,
            -1,
            {
              type: "ReturnInvoice",
              referenceCode: number,
              taxOverride: { type: "TaxDate", taxDate: on, reason: "Credit note" },
            },
            () => ({}),
          ),
      };
    }),
});
