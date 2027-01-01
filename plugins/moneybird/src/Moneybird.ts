/**
 * Moneybird, a program with which small companies in the Netherlands keep their books. A document becomes an external
 * sales invoice there, as others have made it, with its PDF.
 *
 * @see https://developer.moneybird.com/
 */
import { Bookkeeper, Domain, Failure, Http, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Duration, Effect, Number, Option, Predicate, Record, Schema, Stream, String } from "effect";
import { HttpClientRequest } from "effect/http";

import { changesOf, Contact, numberOf, wantedOf } from "./Contacts.ts";

const netherlands = Domain.CountryCode.make("NL");

const Category = Schema.Struct({ id: Schema.String, name: Schema.String, account_type: Schema.String });
const TaxRate = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  percentage: Schema.NullOr(Schema.FiniteFromString),
  /** Nothing if it is one of the Netherlands. */
  country: Schema.NullOr(Schema.String),
});
type TaxRate = typeof TaxRate.Type;

const Payment = Schema.Struct({
  id: Schema.String,
  transaction_identifier: Schema.NullOr(Schema.String),
  price: Schema.FiniteFromString,
});
const Invoice = Schema.Struct({
  id: Schema.String,
  reference: Schema.NullOr(Schema.String),
  total_price_incl_tax: Schema.FiniteFromString,
  payments: Schema.Array(Payment),
  attachments: Schema.Array(Schema.Json),
});

/** It says what is wrong in one text, or in some for each field. */
const Problem = Schema.Struct({
  error: Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.Array(Schema.Json))]),
});

const explained = Effect.fnUntraced(function* (answer: Http.Answer) {
  if (answer.status === 401) return yield* Failure.refused("Moneybird does not accept the API token.");
  const detail = yield* Http.json(Problem)(answer).pipe(
    Effect.map(({ error }) =>
      Predicate.isString(error)
        ? error
        : Array.join(
            Array.map(
              Record.toEntries(error),
              ([field, problems]) => `${field}: ${Array.join(Array.filter(problems, Predicate.isString), ", ")}`,
            ),
            ". ",
          ),
    ),
    Effect.orElseSucceed(() => `The answer has the status ${answer.status}.`),
  );
  return yield* answer.status === 429 || answer.status >= 500 ? Failure.unreachable(detail) : Failure.refused(detail);
});

/** As many as an answer has at most. */
const perPage = 100;

const inEuros = (amount: Money.Amount.Amount, { currency }: Pick<Bookkeeper.Bill, "currency">) =>
  Money.toDecimal({ amount, currency }, 2);

const byHand = (reason: string) => Failure.refused(`${reason} Enter the document by hand.`);

export const moneybird = Bookkeeper.make({
  settings: Schema.Struct({
    token: Setting.Secret,
    administration: Setting.Line,
    category: Setting.OptionalLine,
    untaxed: Setting.OptionalLine,
    reverseCharge: Setting.OptionalLine,
    outside: Setting.OptionalLine,
    payments: Setting.Flag,
  }),
  currencies: [Domain.CurrencyCode.make("EUR")],
  open: ({ administration, category, outside, payments, reverseCharge, token, untaxed }) =>
    Effect.gen(function* () {
      const { verifying } = yield* Http.Http;
      const api = `https://moneybird.com/api/v2/${encodeURIComponent(administration)}`;
      const send = (request: HttpClientRequest.HttpClientRequest) =>
        Http.exchange(verifying, request.pipe(HttpClientRequest.bearerToken(token), HttpClientRequest.acceptJson));
      const ask = <S extends Schema.Constraint>(schema: S, request: HttpClientRequest.HttpClientRequest) =>
        Effect.flatMap(send(request), (answer) =>
          Http.isSuccess(answer) ? Http.json(schema)(answer) : explained(answer),
        );
      const post = <S extends Schema.Constraint>(path: string, schema: S, body: object) =>
        ask(schema, HttpClientRequest.post(`${api}/${path}.json`).pipe(HttpClientRequest.bodyJsonUnsafe(body)));
      /** Asks for something of which nobody needs the answer. */
      const have = Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
        const answer = yield* send(request);
        yield* Http.isSuccess(answer) ? Effect.void : explained(answer);
      });

      /** All of a list, which comes in pages. */
      const list = <S extends Schema.Constraint>(
        path: string,
        schema: S,
        filter: Readonly<Record<string, string>> = {},
      ) =>
        Stream.runCollect(
          Stream.paginate(1, (page) =>
            Effect.map(
              ask(
                Schema.Array(schema),
                HttpClientRequest.get(`${api}/${path}.json`).pipe(
                  HttpClientRequest.setUrlParams({ ...filter, page, per_page: perPage }),
                ),
              ),
              (found) => [found, found.length < perPage ? Option.none() : Option.some(page + 1)] as const,
            ),
          ),
        );

      const readRates = list("tax_rates", TaxRate, { filter: "tax_rate_type:sales_invoice,active:true" });
      const rates = yield* Effect.cachedWithTTL(readRates, Duration.hours(1));

      const readCategory = Effect.gen(function* () {
        if (category === "") return null;
        const categories = yield* list("ledger_accounts", Category);
        return yield* Option.match(
          Array.findFirst(categories, (each) => each.name === category && each.account_type === "revenue"),
          {
            onNone: () => Failure.refused(`Moneybird has no category for revenue that is called ${category}.`),
            onSome: ({ id }) => Effect.succeed(id),
          },
        );
      });
      const revenue = yield* Effect.cachedWithTTL(readCategory, Duration.hours(1));

      const named = (all: ReadonlyArray<TaxRate>, name: string) =>
        Option.match(
          Array.findFirst(all, (rate) => rate.name === name),
          {
            onNone: () => Failure.refused(`Moneybird has no active VAT rate for sales that is called ${name}.`),
            onSome: Effect.succeed,
          },
        );

      /** The rate for what is sold without a tax, which only the operator can tell from others without one. */
      const rateWithout = Effect.fnUntraced(function* (
        { buyer, isReverseCharge }: Bookkeeper.Bill,
        all: ReadonlyArray<TaxRate>,
      ) {
        const isInUnion = buyer === null || Array.contains(Domain.memberStates, buyer);
        if (isReverseCharge && buyer === netherlands) {
          return yield* byHand("A company in the Netherlands owes the tax.");
        }
        const name = !isInUnion ? outside : isReverseCharge ? reverseCharge : untaxed;
        if (name !== "") return yield* named(all, name);
        const sold = !isInUnion ? "outside the EU" : isReverseCharge ? "under reverse charge" : "without tax";
        return yield* Failure.refused(`The settings name no VAT rate of Moneybird for what is sold ${sold}.`);
      });

      const rateWith = (percent: number, taxedIn: string | null, all: ReadonlyArray<TaxRate>) =>
        Option.match(
          Array.findFirst(
            all,
            (rate) => rate.percentage === percent && (rate.country ?? netherlands) === (taxedIn ?? "nowhere"),
          ),
          {
            onNone: () => byHand(`Moneybird has no active VAT rate of ${percent} % for ${taxedIn ?? "that"}.`),
            onSome: Effect.succeed,
          },
        );

      const detailsOf = Effect.fnUntraced(function* (bill: Bookkeeper.Bill) {
        const { Amount } = Money;
        const obstacle = Bookkeeper.obstacleOf(bill);
        if (obstacle !== null) return yield* Failure.refused(obstacle);
        if (bill.seller !== netherlands)
          return yield* byHand("wsctl knows Moneybird only for companies in the Netherlands.");
        if (!Bookkeeper.isComputable(bill)) {
          return yield* byHand("The tax is rounded for each line, and Moneybird would come to another sum.");
        }
        const all = yield* rates;
        const ledger = yield* revenue;
        const signed = (amount: Money.Amount.Amount) =>
          inEuros(bill.kind === "credit_note" ? Amount.negate(amount) : amount, bill);
        const parts = Array.filter(
          [
            ...Array.map(bill.taxed, ({ amount, percent, tax }) => ({
              gross: Amount.sum(amount, tax),
              percent: percent ?? 0,
            })),
            { gross: bill.untaxed, percent: 0 },
          ],
          ({ gross }) => gross !== 0,
        );
        const about = bill.corrects === null ? bill.number : `${bill.number} (${bill.corrects})`;
        return yield* Effect.forEach(parts, ({ gross, percent }) =>
          Effect.gen(function* () {
            const rate = yield* percent === 0 ? rateWithout(bill, all) : rateWith(percent, bill.taxedIn, all);
            return {
              description: about,
              price: yield* signed(gross),
              tax_rate_id: rate.id,
              ...(ledger !== null && { ledger_account_id: ledger }),
            };
          }),
        );
      });

      /** The one that a document has become, among those of its customer on its day. */
      const invoiceFor = ({ issuedOn, kind, number }: Bookkeeper.Bill, contact: string) => {
        const day = String.replaceAll("-", "")(issuedOn);
        return Effect.map(
          list("external_sales_invoices", Invoice, { filter: `contact_id:${contact},period:${day}..${day},state:all` }),
          Array.findFirst(
            ({ reference, total_price_incl_tax: total }) =>
              reference === number && total < 0 === (kind === "credit_note"),
          ),
        );
      };

      const attach = (id: string, { content, name }: Bookkeeper.Bill["file"]) =>
        have(
          HttpClientRequest.post(`${api}/external_sales_invoices/${id}/attachment.json`).pipe(
            HttpClientRequest.bodyFormDataRecord({
              file: new File([Uint8Array.from(content)], name, { type: "application/pdf" }),
            }),
          ),
        );

      const pay: Bookkeeper.Bookkeeper["pay"] = Effect.fnUntraced(function* (payment, id) {
        const path = `external_sales_invoices/${encodeURIComponent(id)}`;
        const { payments: known } = yield* ask(Invoice, HttpClientRequest.get(`${api}/${path}.json`));
        const price = yield* inEuros(payment.amount, payment);
        const { strikes } = payment;
        const alike = Array.filter(
          known,
          ({ transaction_identifier: reference }) => reference === (strikes ?? payment).reference,
        );
        const same = Array.findFirst(alike, (each) => Math.abs(each.price) === Math.abs(Number.Number(price)));
        if (strikes !== null) {
          // If it is gone already, only the answer was lost.
          const isGone = Array.isReadonlyArrayEmpty(alike);
          yield* Option.match(same, {
            onNone: () =>
              isGone
                ? Effect.void
                : Failure.refused("Only a part of the payment was taken back. Change it in Moneybird by hand."),
            onSome: ({ id: struck }) => have(HttpClientRequest.delete(`${api}/${path}/payments/${struck}.json`)),
          });
        } else if (!Option.exists(same, (each) => each.price > 0 === payment.amount > 0)) {
          yield* post(`${path}/payments`, Schema.Json, {
            payment: { payment_date: payment.paidOn, price, transaction_identifier: payment.reference },
          });
        }
      });

      const read = Effect.fnUntraced(function* (path: string) {
        const answer = yield* send(HttpClientRequest.get(`${api}/${path}.json`));
        if (answer.status === 404) return Option.none();
        return Option.some(yield* Http.isSuccess(answer) ? Http.json(Contact)(answer) : explained(answer));
      });

      return {
        trial: Effect.gen(function* () {
          const all = yield* readRates;
          yield* Effect.forEach(Array.filter([untaxed, reverseCharge, outside], String.isNonEmpty), (name) =>
            named(all, name),
          );
          yield* readCategory;
        }),
        customer: Effect.fnUntraced(function* (buyer, known) {
          const found = yield* known === null ? Effect.succeedNone : read(`contacts/${encodeURIComponent(known)}`);
          const contact = yield* Option.isSome(found)
            ? Effect.succeed(found)
            : read(`contacts/customer_id/${numberOf(buyer)}`);
          const wanted = wantedOf(buyer);
          if (Option.isNone(contact)) {
            const { id } = yield* post("contacts", Contact, { contact: { ...wanted, customer_id: numberOf(buyer) } });
            return id;
          }
          const { id } = contact.value;
          const changes = changesOf(contact.value, wanted);
          if (!Record.isEmptyRecord(changes)) {
            const request = HttpClientRequest.patch(`${api}/contacts/${encodeURIComponent(id)}.json`);
            yield* ask(Contact, HttpClientRequest.bodyJsonUnsafe(request, { contact: changes }));
          }
          return id;
        }),
        enter: Effect.fnUntraced(function* (bill, contact) {
          const details = yield* detailsOf(bill);
          const { attachments, id } = yield* Effect.flatMap(
            invoiceFor(bill, contact),
            Option.match({
              onSome: Effect.succeed,
              onNone: () =>
                post("external_sales_invoices", Invoice, {
                  external_sales_invoice: {
                    contact_id: contact,
                    reference: bill.number,
                    date: bill.issuedOn,
                    ...(bill.dueOn !== null && { due_date: bill.dueOn }),
                    currency: bill.currency.code,
                    prices_are_incl_tax: true,
                    source: "wsctl",
                    details_attributes: details,
                  },
                }),
            }),
          );
          if (Array.isReadonlyArrayEmpty(attachments)) yield* attach(id, bill.file);
          return { id, address: null };
        }),
        ...(payments && { pay }),
      };
    }),
});
