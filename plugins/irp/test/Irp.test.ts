import { assert, layer } from "@effect/vitest";
import type { InvoiceSystem } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, first, json, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Option, Schema } from "effect";
import { TestClock } from "effect/testing";

import plugin from "../src/index.ts";
import { amount, invoice, note, within } from "./documents.ts";
import { denying, opened, portal, settings } from "./portal.ts";

const Id = Schema.String.pipe(Schema.brand("ClearanceId"));

type System = Effect.Success<ReturnType<typeof portal>>["system"];

const recorded = Effect.fnUntraced(function* (system: System, document: InvoiceSystem.Document = invoice) {
  const written = yield* Effect.orDie(Effect.fromNullishOr(yield* system.write(document, first)));
  return { id: Id.make(document.number), document, writtenAt: yield* DateTime.now, ...written };
});

const only = Effect.fnUntraced(function* (system: System, record: InvoiceSystem.Record) {
  const { outcomes } = yield* system.submit([record]);
  assert.strictEqual(outcomes.length, 1);
  return outcomes[0];
});

const signingIn = "POST /api/eivital/v1.04/auth";
const registering = "POST /api/eicore/v1.03/Invoice";
const Memory = Schema.Struct({ irn: Schema.String });
const irnOf = ({ memory }: InvoiceSystem.Record): string => {
  assert(Schema.is(Memory)(memory));
  return memory.irn;
};

const assertAccepted = (outcome: InvoiceSystem.Outcome | undefined, irn: string) => {
  assert(outcome?.state === "accepted");
  assert.strictEqual(outcome.registered, irn);
  assert.deepStrictEqual(outcome.mark?.facts, [
    { label: "IRN", value: irn },
    { label: "Ack. No.", value: "112010000011474" },
    { label: "Ack. Date", value: "2026-03-04 10:36:07" },
  ]);
  assert.match(outcome.mark?.code ?? "", /^[\w-]+\.[\w-]+\.[\w-]+$/u);
};
const assertRefused = (outcome: InvoiceSystem.Outcome | undefined, ...words: ReadonlyArray<string>) => {
  assert(outcome?.state === "refused");
  for (const part of words) assert.include(outcome.detail, part);
};

layer(database())("Invoice Registration Portals", (it) => {
  it("can be loaded", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("is tried by signing in, with everything secret sealed", () =>
    Effect.gen(function* () {
      const { calls, received, system } = yield* portal();
      yield* system.trial;
      assert.deepStrictEqual(yield* calls, [signingIn]);
      const [asked] = yield* received;
      assert(asked !== undefined);
      assert.isTrue(asked.isVerified);
      assert.strictEqual(asked.url.origin, "https://portal.example.net");
      assert.notInclude(asked.body, settings.password);
      const { Data } = yield* Effect.orDie(
        Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({ Data: Schema.String })))(asked.body),
      );
      const { padding, start } = yield* opened(Data);
      assert.deepStrictEqual(start, [0, 2]);
      assert.isAtLeast(padding.length, 8);

      const denied = yield* portal({}, { password: "another" });
      assert.deepStrictEqual(yield* failureOf(denied.system.trial), {
        reason: "Refused",
        detail: "1007: Authentication Failed. Pl. inform the helpdesk",
      });
      assert.deepStrictEqual(yield* failureOf(portal({}, { publicKey: "MIIB" })), {
        reason: "Refused",
        detail: "The public key of the portal cannot be read. It is one for RSA, in PEM.",
      });
    }),
  );

  it.effect("registers a document, and has what belongs on it", () =>
    Effect.gen(function* () {
      const { calls, system } = yield* portal();
      const record = yield* recorded(system);
      assertAccepted(yield* only(system, record), irnOf(record));
      // The token lasts for hours, so nobody signs in again.
      const other = yield* recorded(system, note("credit_note", "CN/7", [within(250_00, [22_50, 22_50])]));
      assert.strictEqual((yield* only(system, other))?.state, "accepted");
      assert.deepStrictEqual(yield* calls, [signingIn, registering, registering]);
    }),
  );

  it.effect("signs in anew once the token has ended", () =>
    Effect.gen(function* () {
      const { calls, ends, system } = yield* portal();
      yield* system.trial;
      yield* ends;
      const record = yield* recorded(system);
      assertAccepted(yield* only(system, record), irnOf(record));
      assert.deepStrictEqual(yield* calls, [signingIn, registering, signingIn, registering]);
    }),
  );

  it.effect("speaks to somebody between wsctl and the portal", () =>
    Effect.gen(function* () {
      const { calls, received, system } = yield* portal(
        {},
        {
          address: "https://gsp.example.net/irn",
          signInPath: "/v1/auth",
          invoicePath: "v1/invoice/",
          headers: "Ocp-Apim-Subscription-Key: a:b \n\nX-Channel:wsctl",
        },
      );
      const record = yield* recorded(system);
      yield* only(system, record);
      yield* only(system, record);
      assert.deepStrictEqual(yield* calls, [
        "POST /irn/v1/auth",
        "POST /irn/v1/invoice",
        "POST /irn/v1/invoice",
        `GET /irn/v1/invoice/irn/${irnOf(record)}`,
      ]);
      for (const { headers } of yield* received) {
        assert.deepStrictEqual([headers["ocp-apim-subscription-key"], headers["x-channel"]], ["a:b", "wsctl"]);
      }
      const { detail } = yield* failureOf(portal({}, { headers: "geheim" }));
      assert.include(detail, "Each additional header has a line of its own");
      assert.notInclude(detail, "geheim");
    }),
  );

  it.effect("never registers a document twice, also if an answer was lost", () =>
    Effect.gen(function* () {
      const { becomes, registered, system } = yield* portal({ loses: "requests" });
      const record = yield* recorded(system);
      assert.strictEqual((yield* failureOf(system.submit([record]))).reason, "Unreachable");
      assert.deepStrictEqual(yield* registered, []);

      yield* becomes({ loses: "answers" });
      assert.strictEqual((yield* failureOf(system.submit([record]))).reason, "Unreachable");
      assert.deepStrictEqual(yield* registered, [irnOf(record)]);

      yield* becomes({ loses: "nothing" });
      const outcome = yield* only(system, record);
      assertAccepted(outcome, irnOf(record));
      assert.deepStrictEqual(yield* only(system, record), outcome);
      assert.strictEqual((yield* registered).length, 1);
    }),
  );

  it.effect("takes no other document for the one that it has sent", () =>
    Effect.gen(function* () {
      const { system } = yield* portal();
      yield* only(system, yield* recorded(system));
      const lines = [within(2000_00, [180_00, 180_00])];
      const other = yield* recorded(system, { ...invoice, lines, total: amount(2360_00) });
      assertRefused(yield* only(system, other), "2150: Duplicate IRN", "another document under this number");
    }),
  );

  it.effect("asks for what is registered elsewhere, and says how to go on if it is not shown", () =>
    Effect.gen(function* () {
      const { becomes, received, system } = yield* portal();
      const record = yield* recorded(system);
      yield* only(system, record);
      const elsewhere = (irp: string) => ({
        code: "2295",
        message: "IRN is already generated and registered with GSTN Common Portal by another IRP",
        remarks: [
          {
            InfCd: "DUPIRNGLP",
            Desc: {
              Irn: irnOf(record),
              IrnDtl: { RegIrp: irp, Status: "A", RegTime: "2026-03-04 10:36:07", CnclTime: null },
            },
          },
        ],
      });
      yield* becomes({ faults: { [invoice.number]: elsewhere("NIC2") } });
      assertAccepted(yield* only(system, record), irnOf(record));
      const last = Array.last(yield* received);
      assert.strictEqual(Option.getOrThrow(last).headers["irp"], "NIC2");

      yield* becomes({
        faults: { [invoice.number]: elsewhere("IRIS") },
        hides: { code: "2148", message: "Requested IRN data is not available" },
      });
      assertRefused(yield* only(system, record), "2295: ", irnOf(record), "mark this one as accepted");
    }),
  );

  it.effect("waits for a portal that does not show yet what it has, and not for longer than it shows it", () =>
    Effect.gen(function* () {
      const { becomes, system } = yield* portal();
      const record = yield* recorded(system);
      yield* only(system, record);
      yield* becomes({ hides: { code: "2148", message: "Requested IRN data is not available" } });
      assert.deepStrictEqual(yield* only(system, record), { state: "waiting" });
      yield* TestClock.adjust({ days: 3 });
      assertRefused(yield* only(system, record), "2150: Duplicate IRN", irnOf(record));
    }),
  );

  it.effect("says of a document that was cancelled that its number is lost", () =>
    Effect.gen(function* () {
      const { becomes, system } = yield* portal();
      const record = yield* recorded(system);
      yield* only(system, record);
      yield* becomes({ status: "CNL" });
      assertRefused(yield* only(system, record), "cannot be used again");
      yield* becomes({ status: "REJ" });
      assertRefused(yield* only(system, record), "Another portal has registered the document");
      yield* becomes({
        faults: { [invoice.number]: { code: "2278", message: "IRN is already generated and is cancelled" } },
      });
      assertRefused(yield* only(system, record), "2278: ", "cannot be used again");
    }),
  );

  it.effect("says what the portal has against a document, and takes it once that is mended", () =>
    Effect.gen(function* () {
      const fault = { code: "3039", message: "Pincode-560001 does not exists/not related to State" };
      const { becomes, system } = yield* portal({ faults: { [invoice.number]: fault } });
      const bad = yield* recorded(system);
      const good = yield* recorded(system, { ...invoice, number: "INV/2026/43" });
      const { outcomes, rest } = yield* system.submit([bad, good]);
      assert.isNull(rest);
      assert.deepStrictEqual(outcomes[0], { state: "refused", detail: `3039: ${fault.message}` });
      assert.strictEqual(outcomes[1]?.state, "accepted");
      yield* becomes({ faults: {} });
      assert.strictEqual((yield* only(system, bad))?.state, "accepted");
    }),
  );

  it.effect("blames no document for what is wrong with the portal or with who asks", () =>
    Effect.gen(function* () {
      const { becomes, system } = yield* portal({
        faults: { [invoice.number]: { code: "5001", message: "Application error, please contact the helpdesk" } },
      });
      const troubled = yield* recorded(system);
      const good = yield* recorded(system, { ...invoice, number: "INV/2026/43" });
      assert.deepStrictEqual(
        Array.map((yield* system.submit([troubled, good])).outcomes, ({ state }) => state),
        ["waiting", "accepted"],
      );
      assert.deepStrictEqual(yield* failureOf(system.submit([troubled])), {
        reason: "Unreachable",
        detail: "5001: Application error, please contact the helpdesk",
      });

      const answers = {
        Refused: [
          denying({ code: "1011", message: "Client Id is not registered" }),
          denying({ code: "2169", message: "Not an active user" }),
        ],
        Unreachable: [
          json({ Status: 1, Data: "bm90IGxvY2tlZA==", ErrorDetails: null }),
          json({ Status: 1, Data: null }),
          json({ Status: 0 }),
          json("?"),
          { body: "<html></html>" },
          { status: 503, body: "" },
        ],
      };
      for (const answer of answers.Refused) {
        yield* becomes({ faults: {}, instead: { invoice: answer } });
        assert.strictEqual((yield* failureOf(system.submit([troubled, good]))).reason, "Refused");
      }
      for (const answer of answers.Unreachable) {
        yield* becomes({ instead: { invoice: answer } });
        assert.strictEqual((yield* failureOf(system.submit([troubled, good]))).reason, "Unreachable");
      }
      yield* becomes({ instead: {} });
      assert.strictEqual((yield* only(system, troubled))?.state, "accepted");
    }),
  );

  it.effect("keeps what is done if there is no answer from then on", () =>
    Effect.gen(function* () {
      const { calls, system } = yield* portal({
        faults: { "INV/2026/43": { code: "1010", message: "Invalid Gstin/user_name" } },
      });
      const one = yield* recorded(system);
      const two = yield* recorded(system, { ...invoice, number: "INV/2026/43" });
      const three = yield* recorded(system, { ...invoice, number: "INV/2026/44" });
      const { outcomes } = yield* system.submit([one, two, three]);
      assert.deepStrictEqual(
        Array.map(outcomes, ({ state }) => state),
        ["accepted", "waiting"],
      );
      assert.deepStrictEqual(yield* calls, [signingIn, registering, registering]);
    }),
  );
});
