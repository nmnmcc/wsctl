import { assert, layer } from "@effect/vitest";
import type { InvoiceSystem } from "@nmnmcc/wsctl/plugin";
import { Ids } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, json, open, problemsOf, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Duration, Effect, Result, Schema, String } from "effect";
import { Base64, Base64Url } from "effect/encoding";
import { TestClock } from "effect/testing";

import plugin from "../src/index.ts";
import { addressOf, ksef } from "../src/Ksef.ts";
import { creditNote, day, debitNote, invoice, now, unknown } from "./documents.ts";
import { ministry, nip, problem, stateOf, token } from "./ministry.ts";

const settings = { environment: "test", nip, token, persons: false, oss: false };

/** KSeF, which answers as `instead` says where that has an answer. */
const connected = Effect.fnUntraced(function* (instead: (request: Received) => Reply | undefined = () => undefined) {
  const { answer, invoices } = yield* ministry;
  const { calls, opened, received } = yield* open(ksef, settings, (request) => instead(request) ?? answer(request));
  /** Writes the file for a document, as wsctl keeps it. */
  const write = Effect.fnUntraced(function* (document: InvoiceSystem.Document, before = unknown) {
    const file = yield* opened.write(document, before);
    if (file === null) return yield* Effect.die("KSeF is to be told of it.");
    const { content, memory } = file;
    const id = Ids.ClearanceId.make("019b3a5e-0000-7000-8000-0000000000c1");
    return { id, document, content, memory, writtenAt: now } satisfies InvoiceSystem.Record;
  });
  return { calls, invoices, opened, received, write };
});

const isSending = ({ method, url }: Received) =>
  method === "POST" && /^\/v2\/sessions\/online\/[^/]+\/invoices$/u.test(url.pathname);
const isAsking = ({ method, url }: Received) =>
  method === "GET" && /^\/v2\/sessions\/[^/]+\/invoices\/[^/]+$/u.test(url.pathname);

/** Whether it asks how far a sign-in is, and what it can hear. */
const isLooking = ({ url }: Received) => String.startsWith("/v2/auth/rev2/")(url.pathname);
const signIn = (code: number, description: string, ...details: ReadonlyArray<string>) =>
  json({ status: { code, description, details } });

/** Answers some requests in order as it says, and leaves the others to KSeF. */
const once = (matches: (request: Received) => boolean, ...replies: ReadonlyArray<Reply | undefined>) => {
  const waiting = [...replies];
  return (request: Received) => (matches(request) ? waiting.shift() : undefined);
};

const sentAs = (record: InvoiceSystem.Record, outcome: InvoiceSystem.Outcome | undefined): InvoiceSystem.Sent => ({
  ...record,
  reference: outcome?.state === "sent" ? outcome.reference : "",
});

/** Sends a document, and asks what has become of it. */
const settled = Effect.fnUntraced(function* (opened: InvoiceSystem.InvoiceSystem, record: InvoiceSystem.Record) {
  const { outcomes } = yield* opened.submit([record]);
  const [outcome] = yield* opened.progress([sentAs(record, outcomes[0])]);
  return outcome;
});

const lost: Reply = { status: 503, body: "" };
const number = (count: number) => `1234563218-20260304-00000000000${count}-AF`;

layer(database())("KSeF", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it("makes the address of a code as the ministry does", () => {
    // An example of https://github.com/CIRFMF/ksef-api/blob/main/kody-qr.md
    const hash = "UtQp9Gpc51y-u3xApZjIjgkpZ01js-J8KflSPW8WzIE";
    const bytes = Result.getOrThrow(Base64Url.decode(hash));
    assert.strictEqual(
      addressOf("https://qr-test.ksef.mf.gov.pl", "1111111111", day("2026-02-01"), bytes),
      `https://qr-test.ksef.mf.gov.pl/invoice/1111111111/01-02-2026/${hash}`,
    );
  });

  it.effect("signs in with the token, and tells of nothing", () =>
    Effect.gen(function* () {
      const { calls, opened } = yield* connected();
      yield* opened.trial;
      assert.deepStrictEqual(yield* calls, [
        "POST /v2/auth/challenge",
        "GET /v2/security/public-key-certificates",
        "POST /v2/auth/ksef-token",
        "GET /v2/auth/rev2/20260304-AU-0000000001-ABCDEF0123-45",
        "POST /v2/auth/token/redeem",
      ]);
    }),
  );

  it.effect("waits until KSeF has looked at the token, and says why it lets nobody in", () =>
    Effect.gen(function* () {
      const slow = yield* connected(once(isLooking, signIn(100, "Uwierzytelnianie w toku")));
      yield* TestClock.withLive(slow.opened.trial);
      assert.strictEqual(Array.filter(yield* slow.received, isLooking).length, 2);

      const failed = "Uwierzytelnianie zakończone niepowodzeniem z powodu błędnego tokenu";
      const refused = yield* connected(once(isLooking, signIn(450, failed, "Token poza okresem ważności")));
      assert.deepStrictEqual(yield* failureOf(refused.opened.trial), {
        reason: "Refused",
        detail: `450: ${failed} Token poza okresem ważności`,
      });
      const down = yield* connected(once(isLooking, signIn(550, "Operacja została anulowana przez system")));
      assert.strictEqual((yield* failureOf(down.opened.trial)).reason, "Unreachable");
      const strange = yield* connected(
        once(({ url }) => String.endsWith("challenge")(url.pathname), json({ hello: "there" })),
      );
      assert.strictEqual((yield* failureOf(strange.opened.trial)).reason, "Unreachable");
    }),
  );

  it.effect("has invoices registered, with the number and the code on the document", () =>
    Effect.gen(function* () {
      const { calls, invoices, opened, write } = yield* connected();
      const records = [yield* write(invoice), yield* write(debitNote)] as const;
      const { outcomes, rest } = yield* opened.submit(records);
      assert.isNull(rest);
      assert.deepStrictEqual(
        Array.map(outcomes, ({ state }) => state),
        ["sent", "sent"],
      );
      assert.strictEqual((yield* calls).at(-1), "POST /v2/sessions/online/20260304-SO-0000000001-ABCDEF0123-45/close");
      const there = yield* invoices;
      assert.deepStrictEqual(
        Array.map(there, ({ content }) => content),
        Array.map(records, ({ content }) => content),
      );

      const [one, two] = yield* opened.progress([sentAs(records[0], outcomes[0]), sentAs(records[1], outcomes[1])]);
      const hash = Base64Url.encode(Result.getOrThrow(Base64.decode(there[0]?.hash ?? "")));
      assert.deepStrictEqual(one, {
        state: "accepted",
        registered: number(1),
        mark: {
          code: `https://qr-test.ksef.mf.gov.pl/invoice/1234563218/04-03-2026/${hash}`,
          above: "",
          below: number(1),
          isOnTop: false,
          facts: [{ label: "Numer KSeF", value: number(1) }],
        },
      });
      assert.strictEqual(two?.state === "accepted" ? two.registered : null, number(2));
    }),
  );

  it.effect("registers nothing twice after an answer that was lost", () =>
    Effect.gen(function* () {
      const { answer, invoices } = yield* ministry;
      const isLost = once(isSending, lost);
      // It came there, and only the answer has not come back.
      const { opened } = yield* open(ksef, settings, (request) =>
        Effect.map(answer(request), (reply) => isLost(request) ?? reply),
      );
      const { content, memory } = yield* Effect.fromNullishOr(yield* opened.write(invoice, unknown));
      const id = Ids.ClearanceId.make("019b3a5e-0000-7000-8000-0000000000c1");
      const record = { id, document: invoice, content, memory, writtenAt: now };
      assert.strictEqual((yield* failureOf(opened.submit([record]))).reason, "Unreachable");
      const outcome = yield* settled(opened, record);
      assert.strictEqual(outcome?.state === "accepted" ? outcome.registered : null, number(1));
      assert.strictEqual((yield* invoices).length, 2);
    }),
  );

  it.effect("keeps what was sent before an answer was lost, and sends the rest again", () =>
    Effect.gen(function* () {
      const { calls, opened, write } = yield* connected(once(isSending, undefined, lost));
      const { outcomes, rest } = yield* opened.submit([
        yield* write(invoice),
        yield* write(debitNote),
        yield* write(creditNote),
      ]);
      assert.deepStrictEqual(
        Array.map(outcomes, ({ state }) => state),
        ["sent", "waiting"],
      );
      assert.isNull(rest);
      assert.isTrue(String.endsWith("/close")((yield* calls).at(-1) ?? ""));
    }),
  );

  it.effect("rests for as long as KSeF wants", () =>
    Effect.gen(function* () {
      const busy = { ...json({ detail: "Przekroczono limit" }, 429), headers: { "retry-after": "30" } };
      const later = yield* connected(once(isSending, undefined, busy));
      const some = yield* later.opened.submit([yield* later.write(invoice), yield* later.write(debitNote)]);
      assert.deepStrictEqual(
        Array.map(some.outcomes, ({ state }) => state),
        ["sent", "waiting"],
      );
      assert.deepStrictEqual(some.rest, Duration.seconds(30));

      const atOnce = yield* connected(
        once(({ url }) => url.pathname === "/v2/sessions/online", { ...busy, headers: {} }),
      );
      assert.deepStrictEqual(yield* atOnce.opened.submit([yield* atOnce.write(invoice)]), {
        outcomes: [],
        rest: Duration.seconds(60),
      });

      const asking = yield* connected(once(isAsking, undefined, busy));
      const records = [
        yield* asking.write(invoice),
        yield* asking.write(debitNote),
        yield* asking.write(creditNote),
      ] as const;
      const { outcomes } = yield* asking.opened.submit(records);
      const told = yield* asking.opened.progress([
        sentAs(records[0], outcomes[0]),
        sentAs(records[1], outcomes[1]),
        sentAs(records[2], outcomes[2]),
      ]);
      assert.deepStrictEqual(
        Array.map(told, ({ state }) => state),
        ["accepted", "sent", "sent"],
      );
      assert.strictEqual(Array.filter(yield* asking.received, isAsking).length, 2);
    }),
  );

  it.effect("says why KSeF refuses an invoice, in its words with its code", () =>
    Effect.gen(function* () {
      const details = ["Nieprawidłowy NIP sprzedawcy."];
      const refused = yield* connected(
        once(isAsking, stateOf(450, "Błąd weryfikacji semantyki dokumentu faktury", { details })),
      );
      assert.deepStrictEqual(yield* settled(refused.opened, yield* refused.write(invoice)), {
        state: "refused",
        detail: "450: Błąd weryfikacji semantyki dokumentu faktury Nieprawidłowy NIP sprzedawcy.",
      });
      const large = yield* connected(once(isSending, problem(21_402, "Nieprawidłowy rozmiar pliku.", "Za duży.")));
      const { outcomes } = yield* large.opened.submit([yield* large.write(invoice), yield* large.write(debitNote)]);
      assert.deepStrictEqual(outcomes[0], { state: "refused", detail: "21402: Nieprawidłowy rozmiar pliku. Za duży." });
      assert.strictEqual(outcomes[1]?.state, "sent");
    }),
  );

  it.effect("does not take a failure of KSeF or of the session for a refusal", () =>
    Effect.gen(function* () {
      const replies = [
        stateOf(150, "Trwa przetwarzanie"),
        stateOf(550, "Operacja została anulowana przez system"),
        problem(21_173, "Brak sesji"),
      ];
      const states = yield* Effect.forEach(replies, (reply) =>
        Effect.flatMap(connected(once(isAsking, reply)), ({ opened, write }) =>
          Effect.flatMap(write(invoice), (record) => settled(opened, record)),
        ),
      );
      assert.deepStrictEqual(
        Array.map(states, (one) => one?.state),
        ["sent", "waiting", "waiting"],
      );

      const strange = yield* connected(once(isAsking, stateOf(999, "Nowość")));
      assert.strictEqual(
        (yield* failureOf(Effect.flatMap(strange.write(invoice), (record) => settled(strange.opened, record)))).reason,
        "Unreachable",
      );
      const closed = yield* connected(
        once(isSending, problem(21_180, "Status sesji nie pozwala na wykonanie operacji.")),
      );
      assert.strictEqual(
        (yield* failureOf(Effect.flatMap(closed.write(invoice), (record) => closed.opened.submit([record])))).reason,
        "Unreachable",
      );
      const forbidden = yield* connected(
        once(({ url }) => url.pathname === "/v2/sessions/online", json({ detail: "Brak wymaganych uprawnień" }, 403)),
      );
      assert.deepStrictEqual(
        yield* failureOf(Effect.flatMap(forbidden.write(invoice), (record) => forbidden.opened.submit([record]))),
        {
          reason: "Refused",
          detail: "Brak wymaganych uprawnień",
        },
      );
    }),
  );

  it.effect("refuses an invoice whose number another one has", () =>
    Effect.gen(function* () {
      const { opened, write } = yield* connected();
      yield* settled(opened, yield* write(invoice));
      const other = yield* write({ ...invoice, buyer: { ...invoice.buyer, name: "Someone else" } });
      assert.deepStrictEqual(yield* settled(opened, other), {
        state: "refused",
        detail: "440: Duplikat faktury Duplikat faktury.",
      });
    }),
  );

  it.effect("knows its own invoice again in the try after a refusal", () =>
    Effect.gen(function* () {
      const isHidden = once(
        ({ method, url }) => method === "GET" && String.endsWith("/invoices")(url.pathname),
        json({ detail: "Brak dostępu" }, 403),
      );
      const { opened, write } = yield* connected(isHidden);
      const record = yield* write(invoice);
      yield* opened.submit([record]);
      // Whoever has the token now is not shown what was sent with the one before.
      const refused = yield* settled(opened, record);
      assert.strictEqual(refused?.state, "refused");
      assert.include(refused?.state === "refused" ? refused.detail : "", "mark this one as accepted under its number");

      const again = yield* write({ ...invoice, note: "Written anew" }, { ...unknown, refused: [record.memory] });
      assert.notStrictEqual(again.content, record.content);
      const outcome = yield* settled(opened, again);
      assert.strictEqual(outcome?.state === "accepted" ? outcome.registered : null, number(1));
    }),
  );

  it.effect("compares with the invoice itself if the token may read", () =>
    Effect.gen(function* () {
      const { answer } = yield* ministry;
      const file = { content: "" };
      const { opened } = yield* open(ksef, settings, (request) => {
        const { method, url } = request;
        if (method === "GET" && String.endsWith("/invoices")(url.pathname)) return problem(21_173, "Brak sesji");
        return url.pathname === `/v2/invoices/ksef/${number(1)}` ? { body: file.content } : answer(request);
      });
      const { content, memory } = yield* Effect.fromNullishOr(yield* opened.write(invoice, unknown));
      file.content = content;
      const id = Ids.ClearanceId.make("019b3a5e-0000-7000-8000-0000000000c1");
      const record = { id, document: invoice, content, memory, writtenAt: now };
      yield* opened.submit([record]);
      const outcome = yield* settled(opened, record);
      assert.strictEqual(outcome?.state === "accepted" ? outcome.registered : null, number(1));
    }),
  );

  it.effect("sends again what it cannot ask for, and takes no name for a path", () =>
    Effect.gen(function* () {
      const { opened, received, write } = yield* connected();
      const record = yield* write(invoice);
      assert.deepStrictEqual(yield* opened.progress([{ ...record, reference: "../../tokens" }]), [
        { state: "waiting" },
      ]);
      const strange = yield* connected(
        once(isSending, json({ referenceNumber: "../../../tokens/20260304-EE-1234567890" }, 202)),
      );
      assert.strictEqual(
        (yield* failureOf(Effect.flatMap(strange.write(invoice), (one) => strange.opened.submit([one])))).reason,
        "Unreachable",
      );
      assert.isFalse(Array.some(yield* received, ({ url }) => String.includes("tokens")(url.pathname)));
    }),
  );

  it.effect("keeps the token out of what it says and remembers", () =>
    Effect.gen(function* () {
      const { opened, received, write } = yield* connected();
      const record = yield* write(invoice);
      const outcome = yield* settled(opened, record);
      const all = [record, outcome, yield* received];
      const written = yield* Effect.orDie(Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(all));
      assert.notInclude(written, token);
    }),
  );
});
