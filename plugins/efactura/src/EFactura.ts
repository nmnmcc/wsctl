/**
 * RO e-Factura, through which companies in Romania send their invoices. ANAF checks each file, and puts the seal of the ministry
 * of finance on it: what has the seal is the original of the invoice, and only then has the buyer got it. So wsctl gives a document to the
 * customer once ANAF has sealed it.
 *
 * ANAF registers the same file twice if it comes twice, and nobody can take back what is registered. So a file goes out once.
 * That it does is written down before. If the answer is lost, wsctl looks for the document among all that ANAF has taken for the
 * company, and sends it again only once ANAF has had two days for it and does not have it.
 *
 * @see https://mfinante.gov.ro/ro/web/efactura
 */
import { Domain, Failure, InvoiceSystem, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { and, eq, gte, isNull } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Match, Option, pipe, Result, Schema, Stream, Struct } from "effect";

import { connect, invoiceIn, reasonsIn, Way } from "./Anaf.ts";
import { fill } from "./Invoice.ts";
import { cuiIn, identityOf, isCui } from "./Numbers.ts";
import { strangers, uploads } from "./Tables.ts";
import { afterWorkingDays } from "./WorkingDays.ts";

/** Each goes in a request of its own. */
const most = 50;

/** ANAF takes a thousand requests in a minute, and a while without any is what it wants after more. */
const pause = Duration.minutes(1);

/** So long after it was sent, a document that ANAF does not have is taken for one that has never come there. */
const settling = Duration.days(2);
/** The clocks may differ by so much. */
const leeway = Duration.minutes(10);
/** ANAF lists what is at most sixty days old, and nothing of the future. */
const farthest = Duration.days(59);
const nearest = Duration.minutes(1);

/** So many invoices of others are looked into at once. The next time goes on from there. */
const mostOpened = 200;

/** So long are the reasons for a rejection asked for. After that it is told without them, and SPV has them. */
const patience = Duration.days(1);

/** The law gives so many working days from the day of issue (art. 10 (7) and 10^1 (2^1) of OUG 120/2021). */
const workingDays = 5;

/** Where a file goes. It follows from the buyer, as the file does. */
const Memory = Schema.Struct({ way: Way });
const remembered = Schema.decodeUnknownEffect(Memory);

type Upload = typeof uploads.$inferSelect;

/** By what staff see a document that ANAF works on: its number there, or when it was sent if that is not known. */
const referenceOf = ({ number, sentAt }: Upload): string => number ?? `@${DateTime.formatIso(sentAt)}`;
const sent = (upload: Upload): InvoiceSystem.Outcome => ({ state: "sent", reference: referenceOf(upload) });
const accepted = (number: string): InvoiceSystem.Outcome => ({ state: "accepted", registered: number, mark: null });
const waiting: InvoiceSystem.Outcome = { state: "waiting" };

/** What came of one file, and whether the others can go as well. */
interface Handed {
  readonly outcome: InvoiceSystem.Outcome;
  readonly rest: Duration.Duration | null;
  readonly isLast: boolean;
}

export const efactura = InvoiceSystem.make({
  country: Domain.CountryCode.make("RO"),
  currency: Domain.CurrencyCode.make("RON"),
  isAwaited: true,
  isChained: false,
  isAddressed: false,
  most,
  settings: Schema.Struct({
    environment: Setting.Choice(["production", "test"]),
    cif: Setting.Line.check(Schema.makeFilter((text) => isCui(cuiIn(text)), Setting.like("RO12345674"))),
    clientId: Setting.Line,
    clientSecret: Setting.Secret,
    refreshToken: Setting.Secret,
  }),
  open: Effect.fnUntraced(function* ({ cif: entered, environment, ...credentials }) {
    const cif = cuiIn(entered);
    const anaf = yield* connect({ ...credentials, cif, environment });
    const { read, transaction } = yield* Tables.Database;
    const change = <A, E>(operation: Effect.Effect<A, E, Tables.Writer>) => Effect.orDie(transaction(operation));
    const here = (document: InvoiceSystem.Record["id"]) =>
      and(eq(uploads.environment, environment), eq(uploads.document, document));

    /** What is known of a file that was sent, if it was. */
    const known = (document: InvoiceSystem.Record["id"]) =>
      Effect.map(Effect.orDie(read.select().from(uploads).where(here(document))), Array.head);
    const numbered = (document: InvoiceSystem.Record["id"], number: string) =>
      change(Tables.Writer.use((writer) => writer.update(uploads).set({ number }).where(here(document))));
    /** ANAF does not have it for sure, so it can go once more. */
    const forgotten = (document: InvoiceSystem.Record["id"]) =>
      change(Tables.Writer.use((writer) => writer.delete(uploads).where(and(here(document), isNull(uploads.number)))));

    /** Fails if ANAF cannot be asked. It is tried before anything goes out, so that no answer is lost for nothing. */
    const reached = Effect.gen(function* () {
      const now = yield* DateTime.now;
      yield* anaf.taken(DateTime.subtract(now, { hours: 1 }), DateTime.subtractDuration(now, nearest));
    });

    const handOver = Effect.fnUntraced(function* ({ content, document, id, memory }: InvoiceSystem.Record) {
      const { way } = yield* Effect.orDie(remembered(memory));
      const upload = { environment, document: id, sentAt: yield* DateTime.now, number: null };
      const [own] = yield* change(
        Tables.Writer.use((writer) => writer.insert(uploads).values(upload).onConflictDoNothing().returning()),
      );
      // It went out before, and what became of it is asked.
      if (own === undefined)
        return {
          outcome: Option.match(yield* known(id), { onNone: () => waiting, onSome: sent }),
          rest: null,
          isLast: false,
        } satisfies Handed;
      const uploaded = yield* anaf
        .upload(way, document.kind === "credit_note" ? "CN" : "UBL", content)
        .pipe(Effect.tapError(() => forgotten(id)));
      return yield* Match.valueTags(uploaded, {
        Taken: ({ number }) =>
          Effect.as(numbered(id, number), {
            outcome: sent({ ...own, number }),
            rest: null,
            isLast: false,
          } satisfies Handed),
        Rejected: ({ words }) =>
          Effect.as(forgotten(id), {
            outcome: { state: "refused", detail: words },
            rest: null,
            isLast: false,
          } satisfies Handed),
        Later: () => Effect.as(forgotten(id), { outcome: waiting, rest: pause, isLast: true } satisfies Handed),
        // Nothing more goes out while the answers are lost.
        Unheard: () => Effect.succeed({ outcome: sent(own), rest: null, isLast: true } satisfies Handed),
      });
    });

    /** The number on the invoice that a message is about, which is kept: ANAF gives out each only some times a day. */
    const lookedInto = Effect.fnUntraced(function* (message: string) {
      const invoice = yield* Option.match(invoiceIn(yield* anaf.message(message)), {
        onNone: () => Failure.undocumented,
        onSome: Effect.succeed,
      });
      yield* change(
        Tables.Writer.use((writer) =>
          writer.insert(strangers).values({ environment, message, invoice }).onConflictDoNothing(),
        ),
      );
      return invoice;
    });

    /** Looks for a document whose answer was lost among all that ANAF has taken for the company since it was sent. */
    const lookedFor = Effect.fnUntraced(function* ({ document, id }: InvoiceSystem.Sent, upload: Upload) {
      const now = yield* DateTime.now;
      const from = DateTime.max(
        DateTime.subtractDuration(upload.sentAt, leeway),
        DateTime.subtractDuration(now, farthest),
      );
      const messages = yield* anaf.taken(from, DateTime.subtractDuration(now, nearest));
      // What went out before that and was sealed later is no stranger either, but costs no more than a look.
      const ours = yield* Effect.orDie(
        read
          .select({ number: uploads.number })
          .from(uploads)
          .where(
            and(eq(uploads.environment, environment), gte(uploads.sentAt, DateTime.subtractDuration(from, settling))),
          ),
      );
      const numbers = new Set(Array.map(ours, Struct.get("number")));
      const others = Array.filter(messages, ({ number }) => !numbers.has(number));
      const rows = yield* Effect.orDie(read.select().from(strangers).where(eq(strangers.environment, environment)));
      const seen = new Map(Array.map(rows, ({ invoice, message }) => [message, invoice]));
      const unseen = Array.filter(others, ({ id: message }) => !seen.has(message));
      const found = yield* pipe(
        Array.findFirst(others, ({ id: message }) => seen.get(message) === document.number),
        Option.match({
          onNone: () =>
            Effect.findFirst(Array.take(unseen, mostOpened), ({ id: message }) =>
              Effect.map(lookedInto(message), (invoice) => invoice === document.number),
            ),
          onSome: Effect.succeedSome,
        }),
      );
      if (Option.isSome(found)) {
        const { number } = found.value;
        return yield* Effect.as(numbered(id, number), accepted(number));
      }
      const isSettled =
        unseen.length <= mostOpened && DateTime.isGreaterThan(now, DateTime.addDuration(upload.sentAt, settling));
      return isSettled ? yield* Effect.as(forgotten(id), waiting) : sent(upload);
    });

    const outcomeOf = Effect.fnUntraced(function* (record: InvoiceSystem.Sent) {
      const upload = Option.getOrNull(yield* known(record.id));
      // This environment was never sent it.
      if (upload === null) return waiting;
      const { number } = upload;
      if (number === null) return yield* lookedFor(record, upload);
      return yield* Match.valueTags(yield* anaf.progress(number), {
        Sealed: () => Effect.succeed(accepted(number)),
        Working: () => Effect.succeed(sent(upload)),
        Rejected: Effect.fnUntraced(function* ({ message, words }) {
          const isOld = DateTime.isGreaterThan(yield* DateTime.now, DateTime.addDuration(upload.sentAt, patience));
          const reasons =
            message === null
              ? ""
              : yield* Effect.map(anaf.message(message), reasonsIn).pipe(
                  Effect.catchIf(
                    () => isOld,
                    () => Effect.succeed(""),
                  ),
                );
          return {
            state: "refused",
            detail: reasons === "" ? `${words} (index_incarcare ${number})` : reasons,
          } satisfies InvoiceSystem.Outcome;
        }),
      });
    });

    return {
      inbox: null,
      trial: Effect.andThen(anaf.signIn, reached),
      write: Effect.fnUntraced(function* (document, { taken }) {
        const { buyer, issuedOn, kind, seller } = document;
        const identity = identityOf(buyer);
        // The law asks for nothing that is sold to whoever Romania does not know.
        if (identity._tag === "Stranger") return null;
        if (identity._tag === "Unnumbered")
          return yield* Failure.refused(
            `${buyer.taxId === "" ? "The buyer is a company in Romania and has no tax number." : `The tax number ${buyer.taxId} of the buyer is no CUI.`} RO e-Factura finds a company by it.${
              kind === "invoice"
                ? " Take the invoice back with a credit note, and issue another one once the customer has corrected the number."
                : ""
            }`,
          );
        if (cuiIn(seller.taxId) !== cif)
          return yield* Failure.refused(
            `The tax number ${seller.taxId} of the company is not the CIF ${cif} for which wsctl is connected to RO e-Factura.`,
          );
        const original = Array.findFirst(taken, (one) => one.document.kind === "invoice");
        return {
          content: yield* fill(document, {
            identity,
            original: Option.getOrNull(Option.map(original, Struct.get("document"))),
          }),
          memory: { way: identity._tag === "Company" ? "upload" : "uploadb2c" } satisfies typeof Memory.Type,
          until: afterWorkingDays(issuedOn, workingDays),
          mark: null,
        };
      }),
      submit: Effect.fnUntraced(function* (records) {
        yield* reached;
        const results = yield* Stream.fromIterable(records).pipe(
          Stream.mapEffect((record) => Effect.result(handOver(record))),
          Stream.takeUntil(Result.match({ onFailure: () => true, onSuccess: ({ isLast }) => isLast })),
          Stream.runCollect,
        );
        const [first] = results;
        // Without anything to tell of, the failure is what there is to tell.
        if (first !== undefined && Result.isFailure(first)) return yield* first.failure;
        const handed = Array.getSuccesses(results);
        return {
          outcomes: Array.map(handed, Struct.get("outcome")),
          rest: pipe(Array.last(handed), Option.match({ onNone: () => null, onSome: Struct.get("rest") })),
        };
      }),
      progress: Effect.fnUntraced(function* (records) {
        yield* reached;
        const results = yield* Effect.forEach(records, (record) => Effect.result(outcomeOf(record)));
        const [first] = Array.getFailures(results);
        if (first !== undefined && Array.every(results, Result.isFailure)) return yield* first;
        return Array.map(records, ({ reference }, at): InvoiceSystem.Outcome =>
          pipe(
            Array.get(results, at),
            Option.flatMap(Result.getSuccess),
            // It is asked about once more.
            Option.getOrElse((): InvoiceSystem.Outcome => ({ state: "sent", reference })),
          ),
        );
      }),
    };
  }),
});
