/**
 * e-invoice.be, an access point to Peppol with a public API. A company there
 * has a key of its own, and sends from the Peppol IDs that e-invoice.be has
 * registered for it. That of a sandbox company sends every document by e-mail
 * to the company itself instead of through Peppol, at the same address.
 *
 * A send that is asked for again is answered with `405` once the document is
 * on its way or has arrived, and does not deliver it twice. A document that
 * could not be delivered is sent again in the same way. e-invoice.be does not
 * say why one failed.
 *
 * @see https://docs.e-invoice.be
 */
import { AccessPoint, Domain, Failure, Http, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Option, Result, Schema, Stream, Struct } from "effect";
import { HttpClientRequest } from "effect/http";

const Settings = Schema.Struct({ apiKey: Setting.Secret });

type Settings = typeof Settings.Type;

const base = "https://api.e-invoice.be";

/** The names of documents there, such as `doc-4f8a2c6e…`. They become parts of addresses. */
const Name = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,100}$/u));

const State = Schema.Literals(["DRAFT", "TRANSIT", "FAILED", "SENT", "RECEIVED"]);

const Document = Schema.Struct({ id: Name, state: State });

const named = (reference: string) => Effect.catch(Schema.decodeEffect(Name)(reference), () => Failure.undocumented);

/** A text, or the problems of a request that does not fit, one for each field. */
const Mistake = Schema.Struct({
  detail: Schema.Union([Schema.String, Schema.Array(Schema.Struct({ msg: Schema.String }))]),
});

const explained = (answer: Http.Answer): Effect.Effect<never, Failure.ModuleError> =>
  Effect.flatMap(Effect.option(Http.json(Mistake)(answer)), (failure) => {
    const detail = Option.match(failure, {
      onNone: () => `The answer has the status ${answer.status}.`,
      onSome: ({ detail: said }) =>
        typeof said === "string"
          ? said
          : Array.join(
              Array.map(said, ({ msg }) => msg),
              " ",
            ),
    });
    if (answer.status === 401) return Failure.refused("e-invoice.be does not accept the API key.");
    return answer.status === 429 || answer.status >= 500 ? Failure.unreachable(detail) : Failure.refused(detail);
  });

/** What the states there mean. Only documents that come in are `RECEIVED`. */
const progresses: Readonly<Record<typeof State.Type, AccessPoint.Progress>> = {
  DRAFT: { state: "waiting" },
  TRANSIT: { state: "transit" },
  FAILED: { state: "failed", detail: null },
  SENT: { state: "delivered" },
  RECEIVED: { state: "delivered" },
};

/** What a successful answer says, or the failure that another one tells. */
const understood = <S extends Schema.Constraint>(schema: S) =>
  Effect.fnUntraced(function* (answer: Http.Answer) {
    return Http.isSuccess(answer) ? yield* Http.json(schema)(answer) : yield* explained(answer);
  });

const Moment = Schema.DateTimeUtcFromString;

/** What has arrived, the newest first. If more does meanwhile, the end of a page comes again on the next one. */
const Page = Schema.Struct({
  items: Schema.Array(Schema.Struct({ id: Name, created_at: Moment })),
  has_next_page: Schema.Boolean,
});
const pageSize = 100;

const Party = Schema.optional(Schema.NullOr(Schema.String));

/** What a document that has arrived says, as e-invoice.be has read it. */
const Arrived = Schema.Struct({
  document_type: Schema.Literals([
    "INVOICE",
    "CREDIT_NOTE",
    "DEBIT_NOTE",
    "SELFBILLING_INVOICE",
    "SELFBILLING_CREDIT_NOTE",
  ]),
  created_at: Moment,
  invoice_id: Schema.String,
  invoice_date: Domain.CalendarDate,
  due_date: Schema.optional(Schema.NullOr(Domain.CalendarDate)),
  currency: Domain.CurrencyCode,
  invoice_total: Schema.String,
  vendor_name: Party,
  vendor_tax_id: Party,
  customer_name: Party,
  customer_tax_id: Party,
});

/** What a document is, and whether its buyer has written it for its seller, who is the company itself then. */
const types = {
  INVOICE: { kind: "invoice", isByBuyer: false },
  CREDIT_NOTE: { kind: "credit_note", isByBuyer: false },
  DEBIT_NOTE: { kind: "debit_note", isByBuyer: false },
  SELFBILLING_INVOICE: { kind: "invoice", isByBuyer: true },
  SELFBILLING_CREDIT_NOTE: { kind: "credit_note", isByBuyer: true },
} as const;

/** Files lie elsewhere, at addresses that hold for an hour and need no key. */
const Original = Schema.Struct({ file_name: Schema.String, signed_url: Schema.String });
const Attachments = Schema.Array(Schema.Struct({ file_name: Schema.String, file_url: Schema.String }));

export const einvoicebe = AccessPoint.make({
  settings: Settings,
  // Its documentation names Peppol BIS Billing 3.0 alone.
  variants: [],
  open: ({ apiKey }) =>
    Effect.map(Http.Http, ({ verifying: client }) => {
      const send = (request: HttpClientRequest.HttpClientRequest) =>
        Http.exchange(client, request.pipe(HttpClientRequest.bearerToken(apiKey), HttpClientRequest.acceptJson));

      const fileAt = (url: string) =>
        Stream.unwrap(
          Effect.flatMap(Http.opened(client, HttpClientRequest.get(url)), (answer) =>
            Result.isSuccess(answer) ? Effect.succeed(answer.success) : explained(answer.failure),
          ),
        );

      return {
        trial: send(HttpClientRequest.get(`${base}/api/me/`)).pipe(
          Effect.flatMap((answer) => (Http.isSuccess(answer) ? Effect.void : explained(answer))),
        ),
        upload: (ubl) =>
          send(
            HttpClientRequest.post(`${base}/api/documents/ubl`).pipe(
              HttpClientRequest.bodyFormDataRecord({
                file: new File([ubl], "document.xml", { type: "application/xml" }),
              }),
            ),
          ).pipe(
            Effect.flatMap(understood(Document)),
            Effect.map(({ id }) => id),
          ),
        // Without the IDs it would take them from the tax numbers in the document, which need not be those of Peppol.
        send: (reference, { receiver, sender }) =>
          send(
            HttpClientRequest.post(`${base}/api/documents/${reference}/send`).pipe(
              HttpClientRequest.setUrlParams({
                sender_peppol_scheme: sender.scheme,
                sender_peppol_id: sender.value,
                receiver_peppol_scheme: receiver.scheme,
                receiver_peppol_id: receiver.value,
              }),
            ),
          ).pipe(
            Effect.flatMap((answer) =>
              Http.isSuccess(answer) || answer.status === 405 ? Effect.void : explained(answer),
            ),
          ),
        progress: (reference) =>
          send(HttpClientRequest.get(`${base}/api/documents/${reference}`)).pipe(
            Effect.flatMap(understood(Document)),
            Effect.map(({ state }) => progresses[state]),
          ),
        inbox: {
          arrived: (since) =>
            Stream.paginate(1, (page: number) =>
              send(
                HttpClientRequest.get(`${base}/api/inbox/`).pipe(
                  HttpClientRequest.setUrlParams({
                    sort_by: "created_at",
                    sort_order: "desc",
                    page: `${page}`,
                    page_size: `${pageSize}`,
                  }),
                ),
              ).pipe(
                Effect.flatMap(understood(Page)),
                Effect.map(
                  ({ has_next_page: goesOn, items }) =>
                    [items, goesOn ? Option.some(page + 1) : Option.none()] as const,
                ),
              ),
            ).pipe(
              Stream.takeWhile(({ created_at: at }) => DateTime.isGreaterThanOrEqualTo(at, since)),
              Stream.runCollect,
              Effect.map((found) => Array.dedupe(Array.map(found, Struct.get("id")))),
            ),
          fetched: Effect.fnUntraced(function* (reference) {
            const name = yield* named(reference);
            const document = `${base}/api/documents/${name}`;
            const arrived = yield* Effect.flatMap(send(HttpClientRequest.get(document)), understood(Arrived));
            const { isByBuyer, kind } = types[arrived.document_type];
            const original = yield* Effect.flatMap(
              send(HttpClientRequest.get(`${document}/ubl`)),
              understood(Original),
            );
            const answer = yield* send(HttpClientRequest.get(`${document}/attachments`));
            // If it has none, there is no list of them either.
            const attachments = answer.status === 404 ? [] : yield* understood(Attachments)(answer);
            return {
              kind,
              number: arrived.invoice_id,
              supplier: {
                name: (isByBuyer ? arrived.customer_name : arrived.vendor_name) ?? "",
                taxId: (isByBuyer ? arrived.customer_tax_id : arrived.vendor_tax_id) ?? null,
              },
              issuedOn: arrived.invoice_date,
              dueOn: arrived.due_date ?? null,
              total: yield* Money.fromDecimal(
                arrived.invoice_total,
                arrived.currency,
                Money.usualDecimals(arrived.currency),
                "e-invoice.be",
              ),
              arrivedAt: arrived.created_at,
              files: [
                { name: original.file_name, content: fileAt(original.signed_url) },
                ...Array.map(attachments, ({ file_name: called, file_url: url }) => ({
                  name: called,
                  content: fileAt(url),
                })),
              ],
            } satisfies AccessPoint.Received;
          }),
        },
      };
    }),
});
