/**
 * KSeF, in which companies in Poland issue their invoices: an invoice is none before the system has given it a number.
 * wsctl sends each as it is issued and gives it to the customer once KSeF has taken it, with the number and the code by
 * which anybody can look it up.
 *
 * The same invoice is never registered twice. KSeF knows an invoice by the NIP of the seller, its kind and its number, and
 * answers a second one with the number of the first. Whether that is the same is seen by its hash.
 *
 * @see https://ksef.podatki.gov.pl
 */
import { Domain, Failure, InvoiceSystem, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Duration, Effect, Option, pipe, type Redacted, Result, Schema, Stream, String } from "effect";
import { Digest } from "effect/crypto";
import { Base64, Base64Url } from "effect/encoding";

import { Busy, connect, type Found, Place, wordsOf } from "./Api.ts";
import { fill } from "./Form.ts";
import { identityOf, isNip, nipIn } from "./Numbers.ts";
import { nextWorkingDay } from "./WorkingDays.ts";

/** Each environment knows its own companies, tokens and invoices. What the last two are told has no effect in law. */
const environments = {
  production: { api: "https://api.ksef.mf.gov.pl/v2", codes: "https://qr.ksef.mf.gov.pl" },
  demo: { api: "https://api-demo.ksef.mf.gov.pl/v2", codes: "https://qr-demo.ksef.mf.gov.pl" },
  test: { api: "https://api-test.ksef.mf.gov.pl/v2", codes: "https://qr-test.ksef.mf.gov.pl" },
};

/** KSeF takes thirty invoices in a minute. */
const most = 30;

/**
 * The hashes of the file, and of the files that were made of the same document before it and refused. KSeF can have one of
 * those after all, if it was refused only because nobody could say whose it was.
 */
const Memory = Schema.Struct({ hashes: Schema.NonEmptyArray(Schema.String) });
const remembered = Schema.decodeUnknownOption(Memory);

/** The hashes in what was kept of a file. */
const hashesIn = (memory: Schema.Json): ReadonlyArray<string> =>
  Option.match(remembered(memory), { onNone: () => [], onSome: ({ hashes }) => hashes });

/** The address at which anybody finds an invoice who has its code, by the hash of its file. */
export const addressOf = (host: string, nip: string, issuedOn: Domain.CalendarDate, hash: Uint8Array): string => {
  const written = pipe(issuedOn, String.split("-"), Array.reverse, Array.join("-"));
  return `${host}/invoice/${nip}/${written}/${Base64Url.encode(hash)}`;
};

/** Does something with each, one after the other, up to where nothing more can come of it. */
const inTurn = <A, B, E, R>(
  all: Array.NonEmptyReadonlyArray<A>,
  act: (one: A) => Effect.Effect<B, E, R>,
  isEnd: (result: Result.Result<B, E>) => boolean,
) =>
  Stream.fromIterable(all).pipe(
    Stream.mapEffect((one) => Effect.result(act(one))),
    Stream.takeUntil(isEnd),
    Stream.runCollect,
  );

const isBusy = (error: unknown): error is Busy => error instanceof Busy;

/** For whoever cannot be told to wait. */
const patiently = <A, E, R>(effect: Effect.Effect<A, Busy | E, R>) =>
  Effect.catchIf(effect, isBusy, ({ pause }) =>
    Failure.unreachable(`KSeF wants no more requests for ${Math.ceil(Duration.toSeconds(pause))} seconds.`),
  );

const isStop = Result.match({ onFailure: isBusy, onSuccess: () => false });

const placeIn = Schema.decodeUnknownOption(Place);

/** What KSeF says of an invoice while it works on it, once it has taken it, and if it has one of the same number. */
const working = [100, 150];
const taken = 200;
const duplicate = 440;
/** The invoice was not taken for a reason that has nothing to do with it. */
const passing = [405, 500, 550];
/** KSeF does not want the invoice, and never will. */
const final = [410, 415, 430, 435, 450];

export const ksef = InvoiceSystem.make({
  country: Domain.CountryCode.make("PL"),
  currency: Domain.CurrencyCode.make("PLN"),
  isAwaited: true,
  isChained: false,
  isAddressed: false,
  most,
  settings: Schema.Struct({
    environment: Setting.Choice(["production", "demo", "test"]),
    nip: Setting.Line.check(Schema.makeFilter((text) => isNip(nipIn(text)), Setting.like("123-456-32-18"))),
    token: Setting.Secret,
    persons: Setting.Flag,
    oss: Setting.Flag,
  }),
  open: Effect.fnUntraced(function* ({ environment, nip: entered, oss, persons, token }) {
    const { api, codes } = environments[environment];
    const nip = nipIn(entered);
    const { digest } = yield* Digest.Digest;
    const { find, hashOf, session, signIn } = yield* connect(api, nip, token);
    const hashOfFile = (content: string) =>
      Effect.map(digest(Digest.sha256, new TextEncoder().encode(content)), Base64.encode);

    /** What the document shows once KSeF has taken the file with this hash under a number. */
    const accepted = Effect.fnUntraced(function* (
      { issuedOn }: InvoiceSystem.Document,
      number: string | null | undefined,
      hash: string,
    ) {
      const bytes = Result.getOrNull(Base64.decode(hash));
      if (number == null || bytes === null) return yield* Failure.undocumented;
      return {
        state: "accepted",
        registered: number,
        mark: {
          code: addressOf(codes, nip, issuedOn, bytes),
          above: "",
          below: number,
          isOnTop: false,
          facts: [{ label: "Numer KSeF", value: number }],
        },
      } satisfies InvoiceSystem.Outcome;
    });

    /** Another invoice has the number already, or this one was sent before and nobody has heard the answer. */
    const settleDuplicate = Effect.fnUntraced(function* (
      access: Redacted.Redacted,
      { content, document, memory }: InvoiceSystem.Sent,
      { status }: Found,
    ) {
      const { originalKsefNumber: number, originalSessionReferenceNumber: earlier } = status.extensions ?? {};
      if (number == null) return yield* Failure.undocumented;
      const first = yield* hashOf(access, earlier ?? null, number);
      if (first === null)
        return {
          state: "refused",
          detail: `${wordsOf(status)} KSeF does not show that invoice to the owner of the token. If it is this one, mark this one as accepted under its number.`,
        } satisfies InvoiceSystem.Outcome;
      const own = [yield* hashOfFile(content), ...hashesIn(memory)];
      return Array.contains(own, first)
        ? yield* accepted(document, number, first)
        : ({ state: "refused", detail: wordsOf(status) } satisfies InvoiceSystem.Outcome);
    });

    const outcomeOf = Effect.fnUntraced(function* (
      access: Redacted.Redacted,
      sent: InvoiceSystem.Sent,
    ): Effect.fn.Return<InvoiceSystem.Outcome, Busy | Failure.ModuleError> {
      const place = Option.getOrNull(placeIn(sent.reference));
      const found = place === null ? null : yield* find(access, place);
      // KSeF does not know it under this name, or not for this token. Sent once more, it is known for a duplicate.
      if (found === null) return { state: "waiting" };
      const { code } = found.status;
      if (Array.contains(working, code)) return { state: "sent", reference: sent.reference };
      if (code === taken) return yield* accepted(sent.document, found.ksefNumber, yield* hashOfFile(sent.content));
      if (code === duplicate) return yield* settleDuplicate(access, sent, found);
      if (Array.contains(passing, code)) return { state: "waiting" };
      if (Array.contains(final, code)) return { state: "refused", detail: wordsOf(found.status) };
      return yield* Failure.undocumented;
    });

    return {
      inbox: null,
      trial: patiently(Effect.asVoid(signIn)),
      write: Effect.fnUntraced(function* (document, { now, refused, taken: before }) {
        const { buyer, issuedOn, kind, seller } = document;
        const original = Option.getOrNull(Array.findFirst(before, (one) => one.document.kind === "invoice"));
        const identity = identityOf(buyer);
        const isPrivate = !buyer.isCompany && identity._tag === "None";
        // What KSeF knows is corrected there, whoever has bought.
        if (isPrivate && !persons && original === null) return null;
        if (identity._tag === "Mistyped")
          return yield* Failure.refused(
            `The tax number ${buyer.taxId} of the buyer is no NIP. ${
              kind === "invoice"
                ? "Take the invoice back with a credit note, and issue another one once the customer has corrected the number."
                : ""
            }`,
          );
        if (nipIn(seller.taxId) !== nip)
          return yield* Failure.refused(
            `The tax number ${seller.taxId} of the company is not the NIP ${nip} for which wsctl is connected to KSeF.`,
          );
        const content = yield* fill(document, { nip, identity, isInOss: oss, original, now });
        const hash = yield* hashOfFile(content);
        return {
          content,
          memory: { hashes: [hash, ...Array.dedupe(Array.flatMap(refused, hashesIn))] },
          until: nextWorkingDay(issuedOn),
          mark: null,
        };
      }),
      submit: Effect.fnUntraced(
        function* (records) {
          const access = yield* signIn;
          const hand = yield* session(access);
          const results = yield* inTurn(records, ({ content }) => hand(content), Result.isFailure);
          const trouble = Array.findFirst(results, Result.isFailure);
          // Without anything to tell of, the failure is what there is to tell.
          if (Option.isSome(trouble) && results.length === 1) return yield* trouble.value.failure;
          return {
            outcomes: Array.map(
              results,
              Result.match({
                // Whether it came there, nobody knows. Sent once more, it is known for a duplicate.
                onFailure: (): InvoiceSystem.Outcome => ({ state: "waiting" }),
                onSuccess: (handed): InvoiceSystem.Outcome =>
                  handed._tag === "Taken"
                    ? { state: "sent", reference: handed.reference }
                    : { state: "refused", detail: handed.words },
              }),
            ),
            rest: Option.isSome(trouble) && isBusy(trouble.value.failure) ? trouble.value.failure.pause : null,
          };
        },
        Effect.scoped,
        Effect.catchTag("Busy", ({ pause }) => Effect.succeed({ outcomes: [], rest: pause })),
      ),
      progress: Effect.fnUntraced(function* (records) {
        const access = yield* signIn;
        const results = yield* inTurn(records, (sent) => outcomeOf(access, sent), isStop);
        const trouble = Array.findFirst(results, Result.isFailure);
        if (Option.isSome(trouble) && Array.every(results, Result.isFailure)) return yield* trouble.value.failure;
        return Array.map(records, ({ reference }, at): InvoiceSystem.Outcome =>
          pipe(
            Array.get(results, at),
            Option.flatMap(Result.getSuccess),
            // It is asked about once more.
            Option.getOrElse((): InvoiceSystem.Outcome => ({ state: "sent", reference })),
          ),
        );
      }, patiently),
    };
  }),
});
