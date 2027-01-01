/**
 * sevdesk, a program with which small companies in Germany keep their books. A document becomes a receipt there, and a
 * payment a transaction on an account that is for that, with which the receipt is booked.
 *
 * @see https://api.sevdesk.de/
 */
import { Bookkeeper, Domain, Failure, Http, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Duration, Effect, Equal, Option, Redacted, Schema } from "effect";
import { HttpClientRequest, type UrlParams } from "effect/http";

import { Guide, receiptOf } from "./Receipts.ts";

const api = "https://my.sevdesk.de/api/v1";

const Known = Schema.Struct({ id: Schema.String });
/** Of what was made, sevdesk answers with the whole in `objects`, which its reference leaves out. */
const Made = Schema.Union([Schema.Struct({ objects: Known }), Known]);
const MadeReceipt = Schema.Union([
  Schema.Struct({ objects: Schema.Struct({ voucher: Known }) }),
  Schema.Struct({ voucher: Known }),
]);
const Uploaded = Schema.Struct({ objects: Schema.Struct({ filename: Schema.String }) });
const some = <S extends Schema.Constraint>(schema: S) => Schema.Struct({ objects: Schema.Array(schema) });

const Receipt = Schema.Struct({
  id: Schema.String,
  description: Schema.NullOr(Schema.String),
  sumGross: Schema.FiniteFromString,
  paidAmount: Schema.NullOr(Schema.Finite),
});
const Account = Schema.Struct({ id: Schema.String, name: Schema.String, type: Schema.String });
const Transaction = Schema.Struct({
  id: Schema.String,
  paymtPurpose: Schema.NullOr(Schema.String),
  status: Schema.String,
});

/** What wsctl tells of a contact. A company has a `name`, and a person only the others. */
const Contact = Schema.Struct({
  name: Schema.NullOr(Schema.String),
  surename: Schema.NullOr(Schema.String),
  familyname: Schema.NullOr(Schema.String),
  vatNumber: Schema.NullOr(Schema.String),
});
const KnownContact = Schema.Struct({ ...Known.fields, ...Contact.fields });

const Problem = Schema.Struct({ error: Schema.Struct({ message: Schema.String }) });

const explained = Effect.fnUntraced(function* (answer: Http.Answer) {
  if (answer.status === 401) return yield* Failure.refused("sevdesk does not accept the API token.");
  const detail = yield* Http.json(Problem)(answer).pipe(
    Effect.map(({ error }) => error.message),
    Effect.orElseSucceed(() => `The answer has the status ${answer.status}.`),
  );
  return yield* answer.status === 429 || answer.status >= 500 ? Failure.unreachable(detail) : Failure.refused(detail);
});

const nothing = (text: string) => (text === "" ? null : text);

/** A name is one field here, and two there. */
const contactOf = ({ company, name, taxId }: Bookkeeper.Buyer): typeof Contact.Type => ({
  name: nothing(company),
  surename: null,
  familyname: company === "" ? name : null,
  vatNumber: nothing(taxId),
});

/** By what a contact can be told from those that somebody has made there. */
const numberOf = ({ number }: Bookkeeper.Buyer) => `wsctl-${number}`;

const reference = (objectName: string, id: string) => ({ id: Number(id), objectName });

export const sevdesk = Bookkeeper.make({
  settings: Schema.Struct({ apiKey: Setting.Secret, account: Setting.Number, payments: Setting.OptionalLine }),
  currencies: [Domain.CurrencyCode.make("EUR")],
  open: ({ account, apiKey, payments }) =>
    Effect.gen(function* () {
      const { verifying } = yield* Http.Http;
      const send = (request: HttpClientRequest.HttpClientRequest) =>
        Http.exchange(
          verifying,
          request.pipe(
            HttpClientRequest.setHeader("authorization", Redacted.value(apiKey)),
            HttpClientRequest.acceptJson,
          ),
        );
      const ask = <S extends Schema.Constraint>(schema: S, request: HttpClientRequest.HttpClientRequest) =>
        Effect.flatMap(send(request), (answer) =>
          Http.isSuccess(answer) ? Http.json(schema)(answer) : explained(answer),
        );
      const list = <S extends Schema.Constraint>(path: string, schema: S, filter: UrlParams.Input = {}) =>
        Effect.map(
          ask(some(schema), HttpClientRequest.get(`${api}/${path}`).pipe(HttpClientRequest.setUrlParams(filter))),
          ({ objects }) => objects,
        );
      const post = <S extends Schema.Constraint>(path: string, schema: S, body: object) =>
        ask(schema, HttpClientRequest.post(`${api}/${path}`).pipe(HttpClientRequest.bodyJsonUnsafe(body)));
      const put = (path: string, body: object) =>
        ask(Schema.Json, HttpClientRequest.put(`${api}/${path}`).pipe(HttpClientRequest.bodyJsonUnsafe(body)));

      const readGuide = Effect.gen(function* () {
        const request = HttpClientRequest.get(`${api}/ReceiptGuidance/forAccountNumber`);
        const answer = yield* send(HttpClientRequest.setUrlParams(request, { accountNumber: account }));
        if (answer.status === 422) return yield* Failure.refused(`sevdesk has no account with the number ${account}.`);
        const { objects } = yield* Http.isSuccess(answer) ? Http.json(some(Guide))(answer) : explained(answer);
        return yield* Option.match(Array.head(objects), {
          onNone: () => Failure.refused(`sevdesk has no account with the number ${account}.`),
          onSome: Effect.succeed,
        });
      });
      const guide = yield* Effect.cachedWithTTL(readGuide, Duration.hours(1));

      const readAccount = Effect.flatMap(list("CheckAccount", Account, { limit: 1000 }), (accounts) =>
        Option.match(
          Array.findFirst(accounts, ({ name, type }) => name === payments && type === "online"),
          {
            onNone: () => Failure.refused(`sevdesk has no account with file import that is called ${payments}.`),
            onSome: ({ id }) => Effect.succeed(id),
          },
        ),
      );
      const paymentAccount = yield* Effect.cachedWithTTL(readAccount, Duration.hours(1));

      /** A contact that is gone there is not known to anybody. */
      const readContact = Effect.fnUntraced(function* (id: string) {
        const answer = yield* send(HttpClientRequest.get(`${api}/Contact/${encodeURIComponent(id)}`));
        if (answer.status === 400 || answer.status === 404) return [];
        return (yield* Http.isSuccess(answer) ? Http.json(some(KnownContact))(answer) : explained(answer)).objects;
      });

      /** The receipt of a document, which the search finds among those whose number only contains that of it. */
      const receiptFor = ({ kind, number }: Bookkeeper.Payment["document"]) =>
        Effect.map(
          list("Voucher", Receipt, { creditDebit: "D", descriptionLike: number, limit: 1000 }),
          Array.findFirst(
            ({ description, sumGross }) => description === number && sumGross < 0 === (kind === "credit_note"),
          ),
        );

      const upload = ({ content, name }: Bookkeeper.Bill["file"]) =>
        Effect.map(
          ask(
            Uploaded,
            HttpClientRequest.post(`${api}/Voucher/Factory/uploadTempFile`).pipe(
              HttpClientRequest.bodyFormDataRecord({
                file: new File([Uint8Array.from(content)], name, { type: "application/pdf" }),
              }),
            ),
          ),
          ({ objects }) => objects.filename,
        );

      const pay: Bookkeeper.Bookkeeper["pay"] = Effect.fnUntraced(function* (payment, receipt) {
        const { amount, currency, document, id, paidOn, through } = payment;
        // What was booked on a receipt can only be taken off it all at once, with what else was paid.
        yield* amount < 0 === (document.kind === "credit_note")
          ? Effect.void
          : Failure.refused("Money that was booked has gone back. Take it off the receipt in sevdesk by hand.");
        const from = reference("CheckAccount", yield* paymentAccount);
        const purpose = Array.join([document.number, payment.reference, id], " / ");
        const day = `${paidOn}T00:00:00Z`;
        const inEuros = (one: Money.Amount.Amount) =>
          Effect.map(Money.toDecimal({ amount: one, currency }, 2), (text) => Number(text));
        const sum = yield* inEuros(amount);
        const found = yield* list("CheckAccountTransaction", Transaction, {
          "checkAccount[id]": from.id,
          "checkAccount[objectName]": from.objectName,
          paymtPurpose: purpose,
        });
        const transaction = yield* Option.match(
          Array.findFirst(found, ({ paymtPurpose }) => paymtPurpose === purpose),
          {
            onNone: () =>
              Effect.map(
                post("CheckAccountTransaction", Made, {
                  valueDate: day,
                  amount: sum,
                  payeePayerName: through,
                  paymtPurpose: purpose,
                  checkAccount: from,
                  status: 100,
                }),
                (made) => ({ ...("objects" in made ? made.objects : made), status: "100" }),
              ),
            onSome: Effect.succeed,
          },
        );
        const book = Effect.gen(function* () {
          const [open] = yield* list(`Voucher/${encodeURIComponent(receipt)}`, Receipt);
          const left = open === undefined ? sum : open.sumGross - (open.paidAmount ?? 0);
          yield* put(`Voucher/${encodeURIComponent(receipt)}/bookAmount`, {
            amount: sum,
            date: day,
            type: Math.abs(sum) + 0.005 < Math.abs(left) ? "N" : "FULL_PAYMENT",
            checkAccount: from,
            checkAccountTransaction: reference("CheckAccountTransaction", transaction.id),
            createFeed: true,
          });
        });
        // One that is linked with the receipt already was booked, and only the answer was lost.
        yield* transaction.status === "100" ? book : Effect.void;
      });

      return {
        trial: Effect.andThen(readGuide, payments === "" ? Effect.void : Effect.asVoid(readAccount)),
        customer: Effect.fnUntraced(function* (buyer, known) {
          const [contact] = yield* known === null
            ? list("Contact", KnownContact, { depth: "1", customerNumber: numberOf(buyer) })
            : readContact(known);
          const wanted = contactOf(buyer);
          if (contact === undefined) {
            const made = yield* post("Contact", Made, {
              ...wanted,
              customerNumber: numberOf(buyer),
              category: { id: 3, objectName: "Category" },
            });
            return "objects" in made ? made.objects.id : made.id;
          }
          const { id, ...now } = contact;
          if (!Equal.equals(now, wanted)) yield* put(`Contact/${encodeURIComponent(id)}`, wanted);
          return id;
        }),
        enter: Effect.fnUntraced(function* (bill, contact) {
          const found = yield* receiptFor(bill);
          if (Option.isSome(found)) return { id: found.value.id, address: null };
          const receipt = yield* receiptOf(bill, contact, yield* guide);
          const filename = yield* upload(bill.file);
          // The last two have to come last, and in this order.
          const made = yield* post("Voucher/Factory/saveVoucher", MadeReceipt, {
            ...receipt,
            voucherPosDelete: null,
            filename,
          });
          return { id: ("objects" in made ? made.objects : made).voucher.id, address: null };
        }),
        ...(payments !== "" && { pay }),
      };
    }),
});
