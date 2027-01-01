/**
 * The approved platforms (plateformes agréées) through which companies in France have to send their invoices to each other.
 * The state has no interface of its own. Each platform may offer the one of the standard XP Z12-013, and one that does is
 * spoken to here in the same way as any other.
 *
 * The same document is never sent twice. Each carries the ID of its record, by which it is looked for before it is sent.
 *
 * @see https://www.impots.gouv.fr/facturation-electronique
 */
import { Domain, Failure, InvoiceSystem, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Duration, Effect, Option, pipe, Result, Schema, Stream, String } from "effect";

import { Busy, connect, type Flow, reasonsOf, wordsIn } from "./Flows.ts";
import { fill, longestText } from "./Form.ts";
import { endpointAt, isInDirectory, partyIn, sirenIn } from "./Parties.ts";

/** What is known again of a file: how the platform is to work on it. */
const Memory = Schema.Struct({ rule: Schema.Literals(["B2B", "B2BInt", "B2C"]) });

/** The names of the sales in the interface, which knows private persons only in one place. */
const rules = { B2B: "B2B", B2BINT: "B2BInt", B2C: "B2C", B2CINT: "B2C" } as const;

/** So many documents go at once. */
const most = 20;

/** What says nothing against the file, which can be sent once more. */
const passing = ["ChecksumMismatch", "OtherTechnicalError"];
/** So often it is sent in all, if nothing else comes of it. */
const mostTries = 3;
const isPassing = (flow: Flow) =>
  Array.match(reasonsOf(flow), {
    onEmpty: () => false,
    onNonEmpty: (reasons) => Array.every(reasons, ({ reasonCode }) => Array.contains(passing, reasonCode)),
  });

/** The platform had a document of the same number before, by the codes of the interface and of the life cycle of invoices. */
const isDuplicate = (words: string) => /AlreadyExistingFlow|DOUBLON|REJ_UNI/u.test(words);

const refusedFor = (words: string): InvoiceSystem.Outcome => ({
  state: "refused",
  detail: isDuplicate(words)
    ? `${words}\nThe platform has had a document with this number, which did not come with this try. If it is the same and the platform has taken it, mark this one as accepted. If the platform has rejected it, the number is used up: take the invoice back with a credit note, and issue another one.`
    : words || "The platform has rejected the file and does not say why.",
});

/** What a customer gets beside the invoice of the platform is a copy, and has to say so. */
const copy = {
  code: "",
  above: "",
  below: "",
  isOnTop: false,
  facts: [{ label: "Duplicata", value: "L’original électronique est transmis par une plateforme agréée." }],
};

type State = Flow["acknowledgement"]["status"];

/**
 * What came of a document by all flows that were made of it. There is more than one if an answer was lost, or if the platform
 * had trouble with one. Nothing if there is none that counts, so that it has to be sent.
 */
const judged = (flows: ReadonlyArray<Flow>, { rule }: typeof Memory.Type): InvoiceSystem.Outcome | null => {
  const inState = (state: State) => Array.findFirst(flows, ({ acknowledgement: { status } }) => status === state);
  const taken = inState("Ok");
  if (Option.isSome(taken))
    return { state: "accepted", registered: taken.value.flowId, mark: rule === "B2B" ? copy : null };
  const open = inState("Pending");
  if (Option.isSome(open)) return { state: "sent", reference: open.value.flowId };
  const words = Array.map(flows.length < mostTries ? Array.filter(flows, (flow) => !isPassing(flow)) : flows, wordsIn);
  // Why one was rejected says more than that there was one before.
  return pipe(
    Array.findFirst(words, (one) => !isDuplicate(one)),
    Option.orElse(() => Array.head(words)),
    Option.match({ onNone: () => null, onSome: refusedFor }),
  );
};

/** Whether the platform has a document, and may still take it. */
const isThere = (outcome: InvoiceSystem.Outcome | null): outcome is InvoiceSystem.Outcome =>
  outcome?.state === "accepted" || outcome?.state === "sent";

const waiting: InvoiceSystem.Outcome = { state: "waiting" };

const isBusy = (error: unknown): error is Busy => error instanceof Busy;
const isStop = Result.match({ onFailure: isBusy, onSuccess: () => false });

/** Does something with each, one after the other, until the platform wants to rest. */
const inTurn = <A, B, E, R>(all: Array.NonEmptyReadonlyArray<A>, act: (one: A) => Effect.Effect<B, E, R>) =>
  Stream.fromIterable(all).pipe(
    Stream.mapEffect((one) => Effect.result(act(one))),
    Stream.takeUntil(isStop),
    Stream.runCollect,
  );

/** For whoever cannot be told to wait. */
const patiently = <A, E, R>(effect: Effect.Effect<A, Busy | E, R>) =>
  Effect.catchIf(effect, isBusy, ({ pause }) =>
    Failure.unreachable(`The platform wants no more requests for ${Math.ceil(Duration.toSeconds(pause))} seconds.`),
  );

const recalled = ({ memory }: InvoiceSystem.Record) => Effect.orDie(Schema.decodeUnknownEffect(Memory)(memory));

/** What a file is called there. Its number may have signs that would make it a path. */
const nameOf = (number: string) => `${String.replace(/[^\w-]/gu, "-")(number)}.xml`;

const Note = Setting.Text.check(Schema.isMaxLength(longestText));

export const facture = InvoiceSystem.make({
  country: Domain.CountryCode.make("FR"),
  currency: Domain.CurrencyCode.make("EUR"),
  isAwaited: true,
  isChained: false,
  isAddressed: true,
  most,
  settings: Schema.Struct({
    flows: Setting.Address,
    tokens: Setting.Address,
    clientId: Setting.Line,
    clientSecret: Setting.Secret,
    organization: Setting.OptionalLine,
    address: Setting.OptionalLine.check(
      Schema.makeFilter((text) => text === "" || isInDirectory(text), { expected: "an address in the directory" }),
    ),
    vat: Setting.Choice(["payments", "debits", "franchise"]),
    penalties: Note,
    recovery: Note,
    discount: Note,
    reported: Setting.Flag,
  }),
  open: Effect.fnUntraced(function* ({ address, discount, penalties, recovery, reported, vat, ...access }) {
    const { find, get, hand } = yield* connect(access);

    const submitted = Effect.fnUntraced(function* (record: InvoiceSystem.Record) {
      const { content, document, id } = record;
      const memory = yield* recalled(record);
      const handed = yield* hand(content, { name: nameOf(document.number), rule: memory.rule, trackingId: id });
      if (handed._tag === "Taken") return { state: "sent", reference: handed.flowId } satisfies InvoiceSystem.Outcome;
      // Something may have come there of a try whose answer was lost, and be seen only now.
      const there = judged(yield* find(id), memory);
      return isThere(there) ? there : refusedFor(handed.words);
    });

    const outcomeOf = Effect.fnUntraced(function* (sent: InvoiceSystem.Sent) {
      const memory = yield* recalled(sent);
      const flow = yield* get(sent.reference);
      const outcome = flow === null ? null : judged([flow], memory);
      return isThere(outcome) ? outcome : (judged(yield* find(sent.id), memory) ?? outcome ?? waiting);
    });

    return {
      inbox: null,
      trial: patiently(Effect.asVoid(find("wsctl"))),
      write: Effect.fnUntraced(function* (document, { taken }) {
        const { kind, seller } = document;
        const buyer = yield* partyIn(document);
        const original = Option.getOrNull(Array.findFirst(taken, (one) => one.document.kind === "invoice"));
        // What the platform knows is corrected there, whoever has bought.
        if (buyer.sale !== "B2B" && !reported && original === null) return null;
        const siren = sirenIn(seller.taxId);
        if (siren === null)
          return yield* Failure.refused(
            `The tax number ${seller.taxId} of the company has no SIREN in it. In France, it is FR with two more characters and the nine digits of the SIREN, or these digits alone. Correct it in Settings → Company details. ${
              kind === "invoice" ? "Then take the invoice back with a credit note, and issue another one." : ""
            }`,
          );
        const content = yield* fill(document, {
          siren,
          endpoint: endpointAt(address === "" ? siren : address),
          buyer,
          scheme: vat,
          notes: { PMD: penalties, PMT: recovery, AAB: discount },
          original: original?.document ?? null,
        });
        return { content, memory: { rule: rules[buyer.sale] }, until: null, mark: null };
      }),
      submit: Effect.fnUntraced(
        function* (records) {
          // What came of an earlier try is known before anything is sent, and so is whether the platform answers at all.
          const known = yield* Effect.forEach(records, (record) =>
            Effect.gen(function* () {
              return { record, outcome: judged(yield* find(record.id), yield* recalled(record)) };
            }),
          );
          const results = yield* inTurn(known, ({ outcome, record }) =>
            outcome === null ? submitted(record) : Effect.succeed(outcome),
          );
          const trouble = Array.findFirst(results, Result.isFailure);
          if (Option.isSome(trouble) && Array.every(results, Result.isFailure)) return yield* trouble.value.failure;
          return {
            // Whether one came there whose answer was lost, nobody knows. It is looked for before it is sent again.
            outcomes: Array.map(
              results,
              Result.getOrElse(() => waiting),
            ),
            rest: pipe(
              Array.last(results),
              Option.flatMap(Result.getFailure),
              Option.filter(isBusy),
              Option.match({ onNone: () => null, onSome: ({ pause }) => pause }),
            ),
          };
        },
        Effect.catchTag("Busy", ({ pause }) => Effect.succeed({ outcomes: [], rest: pause })),
      ),
      progress: Effect.fnUntraced(function* (records) {
        const results = yield* inTurn(records, outcomeOf);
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
