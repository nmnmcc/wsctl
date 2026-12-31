import { assert, layer } from "@effect/vitest";
import type { InvoiceSystem } from "@nmnmcc/wsctl/plugin";
import { Ids } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, json, open, problemsOf, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Duration, Effect, String } from "effect";

import { facture } from "../src/Facture.ts";
import plugin from "../src/index.ts";
import { creditNote, debitNote, invoice, known, person, settings, unknown } from "./documents.ts";
import { flow, platform, problem, search } from "./platform.ts";

const ids = ["019b3a5e-0000-7000-8000-0000000000c1", "019b3a5e-0000-7000-8000-0000000000c2"] as const;

/** A platform that answers as `instead` says where that has an answer, whatever it has done with the request. */
const connected = Effect.fnUntraced(function* (
  instead: (request: Received) => Reply | undefined = () => undefined,
  others: Partial<typeof settings> = {},
) {
  const { answer, kept } = yield* platform;
  const { calls, opened, received } = yield* open(facture, { ...settings, ...others }, (request) =>
    Effect.map(answer(request), (reply) => instead(request) ?? reply),
  );
  /** Writes the file for a document, as wsctl keeps it. */
  const write = Effect.fnUntraced(function* (
    document: InvoiceSystem.Document,
    id: string = ids[0],
    before: InvoiceSystem.Before = unknown,
  ) {
    const file = yield* opened.write(document, before);
    if (file === null) return yield* Effect.die("The platform is to be told of it.");
    const { content, memory } = file;
    return {
      id: Ids.ClearanceId.make(id),
      document,
      content,
      memory,
      writtenAt: unknown.now,
    } satisfies InvoiceSystem.Record;
  });
  return { calls, kept, opened, received, write };
});

const root = "/acme/flow-service/v1/flows";
const isToken = ({ url }: Received) => url.pathname === "/realms/acme/token";
const isSending = ({ method, url }: Received) => method === "POST" && url.pathname === root;
const isSearching = ({ url }: Received) => url.pathname === `${root}/search`;
const isAsking = ({ method }: Received) => method === "GET";

/** Answers some requests in order as it says, and leaves the others to the platform. */
const once = (matches: (request: Received) => boolean, ...replies: ReadonlyArray<Reply | undefined>) => {
  const waiting = [...replies];
  return (request: Received) => (matches(request) ? waiting.shift() : undefined);
};
const always = (matches: (request: Received) => boolean, reply: Reply) => (request: Received) =>
  matches(request) ? reply : undefined;

const sentAs = (record: InvoiceSystem.Record, reference = "flow-1"): InvoiceSystem.Sent => ({ ...record, reference });

/** Asks what has become of a document that was sent. */
const settled = (opened: InvoiceSystem.InvoiceSystem, record: InvoiceSystem.Record, reference?: string) =>
  Effect.map(opened.progress([sentAs(record, reference)]), ([outcome]) => outcome);

const lost: Reply = { status: 504, body: "" };
const copy = {
  code: "",
  above: "",
  below: "",
  isOnTop: false,
  facts: [{ label: "Duplicata", value: "L’original électronique est transmis par une plateforme agréée." }],
};
const accepted = (registered: string): InvoiceSystem.Outcome => ({ state: "accepted", registered, mark: copy });
const waiting: InvoiceSystem.Outcome = { state: "waiting" };
const sent = (reference: string): InvoiceSystem.Outcome => ({ state: "sent", reference });

const wrong = { reasonCode: "REJ_SEMAN", reasonMessage: "SIREN inconnu", item: "BT-47" };
const trouble = { reasonCode: "OtherTechnicalError", reasonMessage: "Try later" };
const failed = (count: number) => flow(`flow-${count}`, ids[0], "Error", trouble);
const twice = { reasonCode: "AlreadyExistingFlow", reasonMessage: "The flow has already been sent and received" };

layer(database())("Approved platforms of France", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("signs in and looks for a flow, and sends nothing", () =>
    Effect.gen(function* () {
      const { calls, opened, received } = yield* connected(undefined, { organization: "acme-1" });
      yield* opened.trial;
      assert.deepStrictEqual(yield* calls, ["POST /realms/acme/token", `POST ${root}/search`]);
      assert.strictEqual((yield* received)[1]?.headers["organization-id"], "acme-1");
      // A token serves for as long as it is valid.
      yield* opened.trial;
      assert.strictEqual(Array.filter(yield* received, isToken).length, 1);
    }),
  );

  it.effect("says why the platform lets nobody in, without the secret", () =>
    Effect.gen(function* () {
      const stranger = yield* connected(undefined, { clientSecret: "wrong" });
      assert.deepStrictEqual(yield* failureOf(stranger.opened.trial), {
        reason: "Refused",
        detail: "invalid_client: Unknown client",
      });
      const closed = yield* connected(always(isSearching, problem(403, "FORBIDDEN_ACCESS", null)));
      assert.deepStrictEqual(yield* failureOf(closed.opened.trial), {
        reason: "Unreachable",
        detail: "FORBIDDEN_ACCESS",
      });
      const strange = yield* connected(always(isSearching, { status: 200, body: "<html></html>" }));
      assert.strictEqual((yield* failureOf(strange.opened.trial)).reason, "Unreachable");
      const busy = yield* connected(always(isSearching, problem(429, "TOO_MANY_REQUESTS", "Slowly")));
      assert.include((yield* failureOf(busy.opened.trial)).detail, "60 seconds");
    }),
  );

  it.effect("asks for a token each time if the platform does not say how long one is valid", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* connected(always(isToken, json({ access_token: "access" })));
      yield* opened.trial;
      yield* opened.trial;
      assert.strictEqual(Array.filter(yield* received, isToken).length, 2);
    }),
  );

  it.effect("sends each document with what the platform is to know of it", () =>
    Effect.gen(function* () {
      const { kept, opened, write } = yield* connected();
      const records = [yield* write(invoice), yield* write({ ...debitNote, buyer: person }, ids[1])] as const;
      assert.deepStrictEqual(yield* opened.submit(records), { outcomes: [sent("flow-1"), sent("flow-2")], rest: null });
      const there = yield* kept;
      assert.deepStrictEqual(
        Array.map(there, ({ content }) => content),
        Array.map(records, ({ content }) => content),
      );
      assert.deepStrictEqual(
        Array.map(there, ({ info: { name, processingRule, trackingId } }) => [name, processingRule, trackingId]),
        [
          ["F-2026-0042.xml", "B2B", ids[0]],
          ["D-2026-0001.xml", "B2C", ids[1]],
        ],
      );
      assert.deepStrictEqual(yield* opened.progress([sentAs(records[0]), sentAs(records[1], "flow-2")]), [
        accepted("flow-1"),
        // Whoever gets no invoice through a platform gets the original from here.
        { state: "accepted", registered: "flow-2", mark: null },
      ]);
    }),
  );

  it.effect("sends nothing twice after an answer that was lost", () =>
    Effect.gen(function* () {
      const { kept, opened, write } = yield* connected(once(isSending, lost));
      const record = yield* write(invoice);
      assert.strictEqual((yield* failureOf(opened.submit([record]))).reason, "Unreachable");
      assert.deepStrictEqual(yield* opened.submit([record]), { outcomes: [accepted("flow-1")], rest: null });
      assert.strictEqual((yield* kept).length, 1);
    }),
  );

  it.effect("takes the first one if a lost one is seen only after the second try", () =>
    Effect.gen(function* () {
      // The platform finds the first one only once it has the second.
      const slow = once(isSearching, undefined, search());
      const losing = once(isSending, lost);
      const late = yield* connected((request) => slow(request) ?? losing(request));
      const record = yield* late.write(invoice);
      yield* Effect.ignore(late.opened.submit([record]));
      assert.deepStrictEqual((yield* late.opened.submit([record])).outcomes, [sent("flow-2")]);
      assert.deepStrictEqual(yield* settled(late.opened, record, "flow-2"), accepted("flow-1"));

      // Another one refuses the second at once.
      const seen = once(isSearching, search(), search(flow("flow-1", ids[0], "Pending")));
      const quick = yield* connected((request) =>
        isSending(request) ? problem(422, "AlreadyExistingFlow", null) : seen(request),
      );
      const again = yield* quick.write(invoice);
      assert.deepStrictEqual((yield* quick.opened.submit([again])).outcomes, [sent("flow-1")]);
    }),
  );

  it.effect("looks for a flow that the platform does not know by its name any more, and else sends it anew", () =>
    Effect.gen(function* () {
      const { opened, write } = yield* connected();
      const record = yield* write(invoice);
      assert.deepStrictEqual(yield* settled(opened, record, "gone"), waiting);
      yield* opened.submit([record]);
      assert.deepStrictEqual(yield* settled(opened, record, "gone"), accepted("flow-1"));
    }),
  );

  it.effect("waits while the platform works on a document", () =>
    Effect.gen(function* () {
      const { opened, write } = yield* connected(always(isAsking, json(flow("flow-1", ids[0], "Pending"))));
      assert.deepStrictEqual(yield* settled(opened, yield* write(invoice)), sent("flow-1"));
    }),
  );

  it.effect("says why the platform rejects a document, in its words with its codes", () =>
    Effect.gen(function* () {
      const rejected = flow(
        "flow-1",
        ids[0],
        "Error",
        { reasonCode: "HINT", reasonMessage: "Fine by us", level: "Warning" },
        wrong,
        { reasonCode: "InvalidSchema", reasonMessage: "" },
      );
      const { opened, write } = yield* connected(
        (request) => always(isAsking, json(rejected))(request) ?? always(isSearching, search(rejected))(request),
      );
      const record = yield* write(invoice);
      const refused = { state: "refused", detail: "REJ_SEMAN: SIREN inconnu (BT-47)\nInvalidSchema" } as const;
      assert.deepStrictEqual(yield* settled(opened, record), refused);
      // It is not sent again after an answer that was lost.
      assert.deepStrictEqual((yield* opened.submit([record])).outcomes, [refused]);

      const silent = yield* connected(always(isAsking, json(flow("flow-1", ids[0], "Error"))));
      const outcome = yield* settled(silent.opened, yield* silent.write(invoice));
      assert.deepStrictEqual(outcome, {
        state: "refused",
        detail: "The platform has rejected the file and does not say why.",
      });
    }),
  );

  it.effect("passes on what the platform says to a file that it does not even look at, and goes on with the next", () =>
    Effect.gen(function* () {
      const refusing = once(isSending, problem(422, "UNPROCESSABLE_ENTITY", "Entity consistency error"));
      const { opened, write } = yield* connected(
        (request) => refusing(request) ?? always(isSearching, search())(request),
      );
      const { outcomes } = yield* opened.submit([yield* write(invoice), yield* write(debitNote, ids[1])]);
      assert.deepStrictEqual(outcomes, [
        { state: "refused", detail: "UNPROCESSABLE_ENTITY: Entity consistency error" },
        sent("flow-2"),
      ]);
    }),
  );

  it.effect("says what to do about a number that the platform had before", () =>
    Effect.gen(function* () {
      const { opened, write } = yield* connected();
      yield* opened.submit([yield* write(invoice)]);
      // Another try of the same document, or somebody else has sent it.
      const other = yield* write(invoice, ids[1]);
      assert.deepStrictEqual((yield* opened.submit([other])).outcomes, [sent("flow-2")]);
      const outcome = yield* settled(opened, other, "flow-2");
      const detail = outcome?.state === "refused" ? outcome.detail : "";
      assert.isTrue(String.startsWith("AlreadyExistingFlow: The flow has already been sent and received\n")(detail));
      assert.include(detail, "mark this one as accepted");
      assert.include(detail, "take the invoice back with a credit note");
    }),
  );

  it.effect("never takes a rejected copy for the end of a document that the platform has", () =>
    Effect.gen(function* () {
      const first = flow("flow-1", ids[0], "Ok");
      const second = flow("flow-2", ids[0], "Error", twice);
      const { opened, write } = yield* connected(
        (request) => always(isAsking, json(second))(request) ?? always(isSearching, search(second, first))(request),
      );
      const record = yield* write(invoice);
      assert.deepStrictEqual(yield* settled(opened, record, "flow-2"), accepted("flow-1"));

      const rejected = flow("flow-1", ids[0], "Error", wrong);
      const both = yield* connected(
        (request) => always(isAsking, json(second))(request) ?? always(isSearching, search(second, rejected))(request),
      );
      assert.deepStrictEqual(yield* settled(both.opened, yield* both.write(invoice), "flow-2"), {
        state: "refused",
        detail: "REJ_SEMAN: SIREN inconnu (BT-47)",
      });
    }),
  );

  it.effect("sends a document again that met trouble at the platform, but not for ever", () =>
    Effect.gen(function* () {
      const after = (...flows: ReadonlyArray<ReturnType<typeof flow>>) =>
        Effect.gen(function* () {
          const { kept, opened, write } = yield* connected(
            (request) => always(isAsking, json(failed(1)))(request) ?? always(isSearching, search(...flows))(request),
          );
          const record = yield* write(invoice);
          const outcome = yield* settled(opened, record);
          const { outcomes } = yield* opened.submit([record]);
          return [outcome?.state, outcomes[0]?.state, (yield* kept).length];
        });
      assert.deepStrictEqual(yield* after(failed(1)), ["waiting", "sent", 1]);
      assert.deepStrictEqual(yield* after(failed(1), failed(2)), ["waiting", "sent", 1]);
      assert.deepStrictEqual(yield* after(failed(1), failed(2), failed(3)), ["refused", "refused", 0]);
    }),
  );

  it.effect("believes only flows that are its own files", () =>
    Effect.gen(function* () {
      const others = search(flow("flow-7", ids[1], "Ok"), {
        ...flow("flow-8", ids[0], "Ok"),
        flowSyntax: "CDAR",
        flowType: "CustomerInvoiceLC",
      });
      const { kept, opened, write } = yield* connected(always(isSearching, others));
      assert.deepStrictEqual((yield* opened.submit([yield* write(invoice)])).outcomes, [sent("flow-1")]);
      assert.strictEqual((yield* kept).length, 1);
    }),
  );

  it.effect("rests for as long as the platform wants", () =>
    Effect.gen(function* () {
      const busy = { ...problem(429, "TOO_MANY_REQUESTS", null), headers: { "retry-after": "30" } };
      const later = yield* connected(once(isSending, undefined, busy));
      assert.deepStrictEqual(
        yield* later.opened.submit([
          yield* later.write(invoice),
          yield* later.write(debitNote, ids[1]),
          yield* later.write(creditNote, "019b3a5e-0000-7000-8000-0000000000c3", known),
        ]),
        { outcomes: [sent("flow-1"), waiting], rest: Duration.seconds(30) },
      );
      const atOnce = yield* connected(once(isSearching, { ...busy, headers: {} }));
      assert.deepStrictEqual(yield* atOnce.opened.submit([yield* atOnce.write(invoice)]), {
        outcomes: [],
        rest: Duration.seconds(60),
      });
      const asking = yield* connected(always(isAsking, busy));
      const { detail, reason } = yield* failureOf(asking.opened.progress([sentAs(yield* asking.write(invoice))]));
      assert.strictEqual(reason, "Unreachable");
      assert.include(detail, "30 seconds");
    }),
  );

  it.effect("does not take a failure of the platform for a word against a document", () =>
    Effect.gen(function* () {
      const replies = [
        problem(500, "INTERNAL_ERROR", null),
        problem(503, "RESOURCE_ERROR", null),
        problem(401, "MISSING_TOKEN", null),
        problem(403, "FORBIDDEN_ACCESS", null),
        { status: 400, body: "<html>Bad gateway</html>" },
        json({ hello: "there" }, 202),
        // The name of a flow becomes a part of an address, and this one would leave its place there.
        json({ flowId: ".." }, 202),
      ];
      for (const reply of replies) {
        const { opened, write } = yield* connected(always(isSending, reply));
        assert.strictEqual((yield* failureOf(opened.submit([yield* write(invoice)]))).reason, "Unreachable");
      }
      const partly = yield* connected(once(isSending, lost));
      const records = [yield* partly.write(invoice), yield* partly.write(debitNote, ids[1])] as const;
      assert.deepStrictEqual((yield* partly.opened.submit(records)).outcomes, [waiting, sent("flow-2")]);

      const strange = yield* connected(once(isAsking, json({ flowId: "flow-1", acknowledgement: { status: "Lost" } })));
      yield* strange.opened.submit(records);
      assert.deepStrictEqual(yield* strange.opened.progress([sentAs(records[0]), sentAs(records[1], "flow-2")]), [
        sent("flow-1"),
        accepted("flow-2"),
      ]);
    }),
  );
});
