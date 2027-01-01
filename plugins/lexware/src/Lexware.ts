/**
 * Lexware Office, a program with which small companies in Germany keep their books. A document becomes a voucher there,
 * which stays open until somebody assigns its payment.
 *
 * @see https://developers.lexware.io/docs/
 */
import { Bookkeeper, Domain, Failure, Http, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Duration, Effect, Equal, Option, pipe, Schedule, Schema, String } from "effect";
import { HttpClientRequest } from "effect/http";

import { changed, Contact, contactOf, newContact } from "./Contacts.ts";

const api = "https://api.lexware.io/v1";

const euro = Domain.CurrencyCode.make("EUR");
const germany = Domain.CountryCode.make("DE");

const Profile = Schema.Struct({
  smallBusiness: Schema.Boolean,
  /** Where sales to private persons in other countries of the European Union are taxed, if that was said there. */
  distanceSalesPrinciple: Schema.optional(Schema.Literals(["ORIGIN", "DESTINATION"])),
});
type Profile = typeof Profile.Type;

const Known = Schema.Struct({ id: Schema.String });
const Contacts = Schema.Struct({ content: Schema.Array(Contact) });
const Vouchers = Schema.Struct({
  content: Schema.Array(Schema.Struct({ id: Schema.String, voucherNumber: Schema.optional(Schema.String) })),
});
const Voucher = Schema.Struct({ files: Schema.Array(Schema.Json) });

/** The three forms in which Lexware Office says what is wrong. */
const Problem = Schema.Struct({
  message: Schema.optional(Schema.NullOr(Schema.String)),
  details: Schema.optional(Schema.Array(Schema.Struct({ field: Schema.String, message: Schema.String }))),
  IssueList: Schema.optional(
    Schema.Array(Schema.Struct({ i18nKey: Schema.NullOr(Schema.String), source: Schema.NullOr(Schema.String) })),
  ),
});

const explained = Effect.fnUntraced(function* (answer: Http.Answer) {
  if (answer.status === 401) return yield* Failure.refused("Lexware Office does not accept the API key.");
  const {
    details = [],
    IssueList = [],
    message,
  } = yield* Http.json(Problem)(answer).pipe(Effect.orElseSucceed((): typeof Problem.Type => ({})));
  const told = [
    ...(message === undefined || message === null ? [] : [message]),
    ...Array.map(details, ({ field, message: problem }) => `${field}: ${problem}`),
    ...Array.map(IssueList, ({ i18nKey, source }) => `${source ?? ""}: ${i18nKey ?? ""}`),
  ];
  const detail = Array.isReadonlyArrayEmpty(told)
    ? `The answer has the status ${answer.status}.`
    : Array.join(told, " ");
  // Somebody has changed the same at the same time, which the next try takes into account.
  const isPassing = answer.status === 409 || answer.status === 429 || answer.status >= 500;
  return yield* isPassing ? Failure.unreachable(detail) : Failure.refused(detail);
});

/** The categories of revenue. Lexware Office has the same IDs for everybody. */
const categories = {
  services: "8f8664a0-fd86-11e1-a21f-0800200c9a66",
  smallBusiness: "f5c7fee8-f184-4e7a-ab04-8f7e7ad6c207",
  /** The buyer owes the tax. */
  reverseCharge: "380a20cb-d04c-426e-b49c-84c22adfa362",
  outside: "ef5b1a6e-f690-4004-9a19-91276348894f",
  /** Electronic services for private persons in the European Union, taxed here or there. */
  taxedHere: "d73b880f-c24a-41ea-a862-18d90e1c3d82",
  taxedThere: "7ecea006-844c-4c98-a02d-aa3142640dd5",
};

const categoryOf = (
  { buyer, isReverseCharge }: Bookkeeper.Bill,
  { distanceSalesPrinciple, smallBusiness }: Profile,
  isTaxed: boolean,
) => {
  if (smallBusiness) return categories.smallBusiness;
  if (buyer === null || buyer === germany) return categories.services;
  if (!Array.contains(Domain.memberStates, buyer)) return isTaxed ? categories.services : categories.outside;
  if (isReverseCharge) return categories.reverseCharge;
  return distanceSalesPrinciple === "DESTINATION" ? categories.taxedThere : categories.taxedHere;
};

/** A text that is searched for, which Lexware Office wants as it would be written in HTML. */
const sought = (text: string) =>
  pipe(text, String.replaceAll("&", "&amp;"), String.replaceAll("<", "&lt;"), String.replaceAll(">", "&gt;"));

/** The same where it is read as a pattern, in which some signs stand for others. */
const soughtLiterally = (text: string) => sought(String.replaceAll(/[\\_%]/gu, "\\$&")(text));

/** Why nobody but a person can say where a bill belongs, if that is so. */
const obstacleOf = ({ advance, buyer, isReverseCharge, secondTax, taxed }: Bookkeeper.Bill): string | null => {
  if (advance !== 0) return "The document also takes a payment in advance. Enter it by hand.";
  if (secondTax !== 0) return "The document has two taxes on the same. Enter it by hand.";
  if (Array.some(taxed, ({ percent }) => percent === null)) {
    return "A service for sales taxes has computed the tax, without a rate. Enter the document by hand.";
  }
  return isReverseCharge && buyer === germany ? "A company in Germany owes the tax. Enter the document by hand." : null;
};

const voucherOf = Effect.fnUntraced(function* (bill: Bookkeeper.Bill, contactId: string, profile: Profile) {
  const { currency, corrects, dueOn, issuedOn, kind, number, taxed, total, untaxed } = bill;
  const { Amount } = Money;
  const inEuros = (amount: Money.Amount.Amount) =>
    Effect.map(Money.toDecimal({ amount, currency }, 2), (text) => Number(text));
  const taxes = Amount.sumAll(Array.map(taxed, ({ tax }) => tax));
  const items = Array.filter(
    [
      ...Array.map(taxed, ({ amount, percent, tax }) => ({ amount: Amount.sum(amount, tax), tax, percent })),
      { amount: untaxed, tax: Amount.zero, percent: 0 },
    ],
    ({ amount }) => amount !== 0,
  );
  return {
    type: kind === "credit_note" ? "salescreditnote" : "salesinvoice",
    voucherNumber: number,
    voucherDate: issuedOn,
    ...(dueOn !== null && { dueDate: dueOn }),
    totalGrossAmount: yield* inEuros(total),
    totalTaxAmount: yield* inEuros(taxes),
    taxType: "gross",
    contactId,
    ...(corrects !== null && { remark: `Zu Rechnung ${corrects}` }),
    voucherItems: yield* Effect.forEach(items, (item) =>
      Effect.all({
        amount: inEuros(item.amount),
        taxAmount: inEuros(item.tax),
        taxRatePercent: Effect.succeed(item.percent),
        categoryId: Effect.succeed(categoryOf(bill, profile, item.tax !== 0)),
      }),
    ),
  };
});

export const lexware = Bookkeeper.make({
  settings: Schema.Struct({ apiKey: Setting.Secret }),
  currencies: [euro],
  open: ({ apiKey }) =>
    Effect.gen(function* () {
      const { verifying } = yield* Http.Http;
      /** It takes two requests in a second. One that was too much has done nothing, and is sent again. */
      const send = (request: HttpClientRequest.HttpClientRequest) =>
        Http.exchange(
          verifying,
          request.pipe(HttpClientRequest.bearerToken(apiKey), HttpClientRequest.acceptJson),
        ).pipe(
          Effect.repeat({
            while: ({ status }) => status === 429,
            schedule: Schedule.exponential("1 second"),
            times: 4,
          }),
        );
      const ask = <S extends Schema.Constraint>(schema: S, request: HttpClientRequest.HttpClientRequest) =>
        Effect.flatMap(send(request), (answer) =>
          Http.isSuccess(answer) ? Http.json(schema)(answer) : explained(answer),
        );
      const post = (path: string, body: object) =>
        ask(Known, HttpClientRequest.post(`${api}/${path}`).pipe(HttpClientRequest.bodyJsonUnsafe(body)));

      const readProfile = ask(Profile, HttpClientRequest.get(`${api}/profile`));
      const profile = yield* Effect.cachedWithTTL(readProfile, Duration.hours(1));

      const read = Effect.fnUntraced(function* (id: string) {
        const answer = yield* send(HttpClientRequest.get(`${api}/contacts/${encodeURIComponent(id)}`));
        if (answer.status === 404) return Option.none();
        return Option.some(yield* Http.isSuccess(answer) ? Http.json(Contact)(answer) : explained(answer));
      });

      /** Whoever was known there before wsctl, or was made when the answer was lost, is not made once more. */
      const find = Effect.fnUntraced(function* (buyer: Bookkeeper.Buyer) {
        if (buyer.email === null) return Option.none();
        const { content } = yield* ask(
          Contacts,
          HttpClientRequest.get(`${api}/contacts`).pipe(
            HttpClientRequest.setUrlParams({ email: soughtLiterally(buyer.email), customer: "true" }),
          ),
        );
        return contactOf(content, buyer.email, buyer);
      });

      const upload = (id: string, { content, name }: Bookkeeper.Bill["file"]) =>
        ask(
          Known,
          HttpClientRequest.post(`${api}/vouchers/${id}/files`).pipe(
            HttpClientRequest.bodyFormDataRecord({
              file: new File([Uint8Array.from(content)], name, { type: "application/pdf" }),
            }),
          ),
        );

      return {
        trial: Effect.asVoid(readProfile),
        customer: Effect.fnUntraced(function* (buyer, known) {
          const contact = yield* known === null ? find(buyer) : read(known);
          const next = Option.flatMap(contact, (found) => changed(found, buyer));
          if (Option.isNone(contact) || Option.isNone(next)) return (yield* post("contacts", newContact(buyer))).id;
          const { id } = contact.value;
          if (!Equal.equals(contact.value, next.value)) {
            const request = HttpClientRequest.put(`${api}/contacts/${encodeURIComponent(id)}`);
            yield* ask(Known, HttpClientRequest.bodyJsonUnsafe(request, next.value));
          }
          return id;
        }),
        enter: Effect.fnUntraced(function* (bill, contactId) {
          const obstacle = obstacleOf(bill);
          if (obstacle !== null) return yield* Failure.refused(obstacle);
          const voucher = yield* voucherOf(bill, contactId, yield* profile);
          const { content } = yield* ask(
            Vouchers,
            HttpClientRequest.get(`${api}/voucherlist`).pipe(
              HttpClientRequest.setUrlParams({
                voucherType: voucher.type,
                voucherStatus: "any",
                voucherNumber: sought(bill.number),
              }),
            ),
          );
          const { id, isWhole } = yield* Option.match(
            Array.findFirst(content, ({ voucherNumber }) => voucherNumber === bill.number),
            {
              onNone: () => Effect.map(post("vouchers", voucher), (made) => ({ id: made.id, isWhole: false })),
              onSome: ({ id: made }) =>
                Effect.map(ask(Voucher, HttpClientRequest.get(`${api}/vouchers/${made}`)), ({ files }) => ({
                  id: made,
                  isWhole: files.length > 0,
                })),
            },
          );
          if (!isWhole) yield* upload(id, bill.file);
          return { id, address: `https://app.lexware.de/permalink/vouchers/view/${id}` };
        }),
      };
    }),
});
