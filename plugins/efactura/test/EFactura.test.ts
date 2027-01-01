import { assert, layer } from "@effect/vitest";
import { Ids, type InvoiceSystem } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Fiber, Layer, String } from "effect";
import { TestClock } from "effect/testing";

import { efactura } from "../src/EFactura.ts";
import plugin from "../src/index.ts";
import { anaf, archive, type File, trouble, unanswered, unwanted } from "./anaf.ts";
import { abroad, cif, creditNote, invoice, now, person, unknown } from "./documents.ts";

type Document = InvoiceSystem.Document;

let count = 0;
/** Each clearance has an ID of its own, also that of another try of the same document. */
const nextId = () => {
  count += 1;
  return Ids.ClearanceId.make(`019b3a5e-0000-7000-8000-${String.padStart(12, "0")(`${count}`)}`);
};

/** wsctl, connected to an ANAF of its own. */
const connected = Effect.gen(function* () {
  yield* TestClock.setTime(DateTime.toEpochMillis(now));
  const played = yield* anaf;
  const context = yield* Layer.build(played.services);
  const open = (more: Readonly<Record<string, string>> = {}) =>
    Effect.provide(efactura.open({ ...played.settings, ...more }), context);
  const opened = yield* open();
  /** Writes the file for a document, as wsctl keeps it. */
  const write = Effect.fnUntraced(function* (document: Document) {
    const file = yield* opened.write(document, unknown);
    if (file === null) return yield* Effect.die("ANAF is to be told of it.");
    const { content, memory } = file;
    return { id: nextId(), document, content, memory, writtenAt: now } satisfies InvoiceSystem.Record;
  });
  /** Sends one document, as often as is wanted. */
  const submit = (record: InvoiceSystem.Record) =>
    Effect.map(opened.submit([record]), ({ outcomes: [outcome] }) => outcome);
  /** Asks what has become of one, as wsctl does while it is on its way. */
  const progress = (record: InvoiceSystem.Record, reference = "any") =>
    Effect.map(opened.progress([{ ...record, reference }]), ([outcome]) => outcome);
  return { ...played, open, opened, write, submit, progress };
});

const callsOf = (name: string) => (calls: ReadonlyArray<string>) => Array.filter(calls, (call) => call === name);

/** The number of a file, by its place among those that ANAF has registered. */
const numberOf = (files: ReadonlyArray<File>, at = 0): string => files[at]?.number ?? "";

const waiting: InvoiceSystem.Outcome = { state: "waiting" };
const sentAs = (reference: string): InvoiceSystem.Outcome => ({ state: "sent", reference });
const acceptedAs = (registered: string): InvoiceSystem.Outcome => ({ state: "accepted", registered, mark: null });
const refusedFor = (detail: string): InvoiceSystem.Outcome => ({ state: "refused", detail });

const tables = database(new URL("../drizzle", import.meta.url));

layer(tables)("RO e-Factura", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("sends an invoice once, and has it accepted once ANAF has sealed it", () =>
    Effect.gen(function* () {
      const { files, progress, requests, submit, work, write } = yield* connected;
      const record = yield* write(invoice);
      const sent = yield* submit(record);
      const all = yield* files;
      const number = numberOf(all);
      assert.deepStrictEqual(sent, sentAs(number));
      assert.deepStrictEqual(
        Array.map(all, ({ content, way }) => [way, content]),
        [["POST /test/FCTEL/rest/upload", record.content]],
      );
      const uploads = Array.filter(yield* requests, ({ call }) => String.endsWith("/upload")(call));
      assert.deepStrictEqual(
        Array.map(uploads, ({ said }) => said),
        [{ standard: "UBL", cif }],
      );

      assert.deepStrictEqual(yield* progress(record), sent);
      yield* work(number);
      assert.deepStrictEqual(yield* progress(record), acceptedAs(number));
      assert.strictEqual((yield* files).length, 1);
    }),
  );

  it.effect("sends what a person has bought to the address for that, and a credit note as one", () =>
    Effect.gen(function* () {
      const { files, opened, requests, write } = yield* connected;
      const records = yield* Effect.all([write({ ...invoice, buyer: person }), write(creditNote)]);
      const { outcomes, rest } = yield* opened.submit(records);
      const numbers = Array.map(yield* files, ({ number }) => number);
      assert.deepStrictEqual(outcomes, Array.map(numbers, sentAs));
      assert.isNull(rest);
      const uploads = Array.filter(yield* requests, ({ call }) => /\/upload(?:b2c)?$/u.test(call));
      assert.deepStrictEqual(
        Array.map(uploads, ({ call, said }) => [call, said["standard"]]),
        [
          ["POST /test/FCTEL/rest/uploadb2c", "UBL"],
          ["POST /test/FCTEL/rest/upload", "CN"],
        ],
      );
    }),
  );

  it.effect("tells nobody of what is sold abroad, but for whoever is registered for VAT in Romania", () =>
    Effect.gen(function* () {
      const { opened } = yield* connected;
      const written = (buyer: Document["buyer"]) => opened.write({ ...invoice, buyer }, unknown);
      assert.isNull(yield* written(abroad("DE", "DE123456789")));
      assert.isNull(yield* written(abroad("US", "")));
      assert.isNull(yield* written(abroad("DE", "", false)));
      // It begins like one of Romania, and is none.
      assert.isNull(yield* written(abroad("US", "RO12345675")));
      const registered = yield* written(abroad("DE", "RO14399840"));
      assert.deepStrictEqual(registered?.memory, { way: "upload" });
    }),
  );

  it.effect("never sends a document again whose answer was lost, and finds it among what ANAF has taken", () =>
    Effect.gen(function* () {
      const { calls, files, meets, progress, submit, work, write } = yield* connected;
      const record = yield* write(invoice);
      yield* meets({ upload: "lost" });
      const sent = yield* submit(record);
      assert.deepStrictEqual(sent, sentAs("@2026-03-04T05:06:07.000Z"));
      yield* meets({});

      // wsctl stopped before it could note that it was sent, and begins anew.
      assert.deepStrictEqual(yield* submit(record), sent);
      // ANAF still works on it, and does not list it meanwhile.
      yield* TestClock.adjust("2 hours");
      assert.deepStrictEqual(yield* progress(record), sent);

      const number = numberOf(yield* files);
      yield* work(number);
      yield* TestClock.adjust("2 hours");
      assert.deepStrictEqual(yield* progress(record), acceptedAs(number));
      // From then on it is known by its number.
      assert.deepStrictEqual(yield* progress(record), acceptedAs(number));
      assert.strictEqual((yield* files).length, 1);
      assert.strictEqual(callsOf("upload")(yield* calls).length, 1);
    }),
  );

  it.effect("finds it also if ANAF had answered with an error of its own, or with nothing that can be read", () =>
    Effect.gen(function* () {
      const { files, meets, progress, submit, work, write } = yield* connected;
      const answers = [
        () => new Response("", { status: 503 }),
        () => Response.json({ timestamp: "", status: 500, error: "Internal", message: "Try again" }, { status: 500 }),
        () => new Response("<html><body>Mentenanță</body></html>"),
        () => new Response("nothing of the kind"),
      ];
      yield* Effect.forEach(answers, (answer, at) =>
        Effect.gen(function* () {
          const record = yield* write({ ...invoice, number: `WS-2026-005${at}` });
          yield* meets({ upload: answer });
          assert.strictEqual((yield* submit(record))?.state, "sent");
          yield* meets({});
          const number = numberOf(yield* files, at);
          yield* work(number);
          yield* TestClock.adjust("1 hour");
          assert.deepStrictEqual(yield* progress(record), acceptedAs(number));
        }),
      );
      assert.strictEqual((yield* files).length, answers.length);
    }),
  );

  it.effect("sends it again only once ANAF has had two days for it and does not have it", () =>
    Effect.gen(function* () {
      const { files, meets, progress, submit, write } = yield* connected;
      const record = yield* write(invoice);
      yield* meets({ upload: "unreached" });
      assert.strictEqual((yield* submit(record))?.state, "sent");
      yield* meets({});

      yield* TestClock.adjust("47 hours");
      assert.strictEqual((yield* progress(record))?.state, "sent");
      assert.strictEqual((yield* submit(record))?.state, "sent");
      assert.deepStrictEqual(yield* files, []);

      yield* TestClock.adjust("2 hours");
      assert.deepStrictEqual(yield* progress(record), waiting);
      const sent = yield* submit(record);
      const all = yield* files;
      assert.deepStrictEqual(sent, sentAs(numberOf(all)));
      assert.strictEqual(all.length, 1);
    }),
  );

  it.effect("waits for as long as ANAF cannot say what it has", () =>
    Effect.gen(function* () {
      const { calls, files, meets, opened, progress, says, submit, write } = yield* connected;
      const record = yield* write(invoice);
      yield* meets({ upload: "unreached" });
      yield* submit(record);
      yield* TestClock.adjust("3 days");

      yield* meets({ listaMesajePaginatieFactura: "unreached" });
      assert.strictEqual((yield* failureOf(progress(record))).reason, "Unreachable");
      yield* meets({});
      const answers = [
        () => trouble("S-au facut deja 100000 interogari de lista mesaje in cursul zilei"),
        () => new Response("", { status: 429 }),
        () => new Response("<html></html>"),
        () => Response.json({ mesaje: [{ id: "../1", id_solicitare: "2" }], numar_total_pagini: 1 }),
        () => Response.json({ mesaje: [], numar_total_pagini: 1_000_000 }),
      ];
      yield* Effect.forEach(answers, (answer) =>
        Effect.gen(function* () {
          yield* says(({ call }) => (String.endsWith("/listaMesajePaginatieFactura")(call) ? answer() : undefined));
          assert.strictEqual((yield* failureOf(progress(record))).reason, "Unreachable");
          // And nothing else goes out either.
          assert.strictEqual((yield* failureOf(opened.submit([record]))).reason, "Unreachable");
        }),
      );
      assert.deepStrictEqual(yield* files, []);
      assert.strictEqual(callsOf("upload")(yield* calls).length, 1);
    }),
  );

  it.effect("does not send again what it was sending when wsctl was stopped", () =>
    Effect.gen(function* () {
      const { files, meets, opened, progress, submit, work, write } = yield* connected;
      const record = yield* write(invoice);
      yield* meets({ upload: "silent" });
      const sending = yield* Effect.forkChild(opened.submit([record]));
      yield* Effect.repeat(Effect.andThen(Effect.yieldNow, files), { until: Array.isReadonlyArrayNonEmpty });
      yield* Fiber.interrupt(sending);
      yield* meets({});

      assert.strictEqual((yield* submit(record))?.state, "sent");
      const all = yield* files;
      assert.strictEqual(all.length, 1);
      const number = numberOf(all);
      yield* work(number);
      yield* TestClock.adjust("1 hour");
      assert.deepStrictEqual(yield* progress(record), acceptedAs(number));
    }),
  );

  it.effect("sends nothing more after a document whose answer was lost, and the others the next time", () =>
    Effect.gen(function* () {
      const { files, meets, opened, write } = yield* connected;
      const records = yield* Effect.all([write(invoice), write({ ...invoice, number: "WS-2026-0043" })]);
      yield* meets({ upload: "lost" });
      const first = yield* opened.submit(records);
      assert.deepStrictEqual(
        Array.map(first.outcomes, ({ state }) => state),
        ["sent"],
      );
      yield* meets({});
      const second = yield* opened.submit(records);
      assert.deepStrictEqual(
        Array.map(second.outcomes, ({ state }) => state),
        ["sent", "sent"],
      );
      assert.deepStrictEqual(
        Array.map(yield* files, ({ content }) => /<cbc:ID>(WS.*?)</u.exec(content)?.[1]),
        ["WS-2026-0042", "WS-2026-0043"],
      );
    }),
  );

  it.effect("sends nothing while ANAF cannot be reached, so that nothing is lost", () =>
    Effect.gen(function* () {
      const { calls, files, meets, submit, write } = yield* connected;
      const record = yield* write(invoice);
      yield* meets({ listaMesajePaginatieFactura: "unreached", upload: "unreached" });
      assert.strictEqual((yield* failureOf(submit(record))).reason, "Unreachable");
      assert.deepStrictEqual(callsOf("upload")(yield* calls), []);
      yield* meets({});
      yield* submit(record);
      assert.strictEqual((yield* files).length, 1);
    }),
  );

  it.effect("looks into each invoice that others have sent for the company once", () =>
    Effect.gen(function* () {
      const { calls, files, meets, progress, strange, submit, work, write } = yield* connected;
      const record = yield* write(invoice);
      yield* TestClock.adjust("1 hour");
      yield* meets({ upload: "lost" });
      yield* submit(record);
      yield* meets({});
      const other = yield* write({ ...invoice, number: "ALT-0042" });
      yield* Effect.forEach(
        [
          other.content,
          String.replace("ALT-0042", "ALT-0043")(other.content),
          `<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:ram"><rsm:ExchangedDocument><ram:ID>WS-2026-42</ram:ID></rsm:ExchangedDocument></rsm:CrossIndustryInvoice>`,
        ],
        strange,
      );
      yield* TestClock.adjust("1 hour");
      assert.strictEqual((yield* progress(record))?.state, "sent");
      yield* TestClock.adjust("1 hour");
      assert.strictEqual((yield* progress(record))?.state, "sent");
      assert.strictEqual(callsOf("descarcare")(yield* calls).length, 3);

      const number = numberOf(yield* files);
      yield* work(number);
      yield* TestClock.adjust("1 hour");
      assert.deepStrictEqual(yield* progress(record), acceptedAs(number));
      assert.strictEqual(callsOf("descarcare")(yield* calls).length, 4);
    }),
  );

  it.effect("finds a document behind more invoices of others than it looks into at once", () =>
    Effect.gen(function* () {
      const { calls, files, meets, progress, strange, submit, work, write } = yield* connected;
      const record = yield* write(invoice);
      yield* TestClock.adjust("1 hour");
      yield* Effect.forEach(Array.range(1, 250), (at) =>
        strange(String.replace(invoice.number, `ALT-${at}`)(record.content)),
      );
      yield* meets({ upload: "lost" });
      yield* submit(record);
      yield* meets({});
      yield* work(numberOf(yield* files, 250));
      yield* TestClock.adjust("3 days");

      // It has not seen all of them, so it does not know yet that the document is not there.
      assert.strictEqual((yield* progress(record))?.state, "sent");
      assert.deepStrictEqual(yield* progress(record), acceptedAs(numberOf(yield* files, 250)));
      assert.strictEqual(callsOf("descarcare")(yield* calls).length, 251);
    }),
  );

  it.effect("waits if it cannot read an invoice that may be the one", () =>
    Effect.gen(function* () {
      const { meets, progress, says, strange, submit, write } = yield* connected;
      const record = yield* write(invoice);
      yield* meets({ upload: "lost" });
      yield* submit(record);
      yield* meets({});
      yield* TestClock.adjust("1 hour");
      yield* strange("");
      yield* TestClock.adjust("3 days");
      const signed = yield* archive([["semnatura.xml", "<Signature/>"]]);
      const answers = [
        () => trouble("S-au facut deja 10 descarcari de mesaj in cursul zilei"),
        () => new Response("PK, but no archive"),
        () => new Response(""),
        () => signed,
      ];
      yield* Effect.forEach(answers, (answer) =>
        Effect.gen(function* () {
          yield* says(({ call }) => (String.endsWith("/descarcare")(call) ? answer() : undefined));
          assert.strictEqual((yield* failureOf(progress(record))).reason, "Unreachable");
        }),
      );
    }),
  );

  it.effect("tells a document that ANAF turns away at once with its words, and sends what was mended", () =>
    Effect.gen(function* () {
      const { files, says, submit, write } = yield* connected;
      const words = "Fisierul transmis nu este valid. org.xml.sax.SAXParseException";
      yield* says(({ call }) => (String.endsWith("/upload")(call) ? unwanted(words) : undefined));
      assert.deepStrictEqual(yield* submit(yield* write(invoice)), refusedFor(words));
      yield* says(() => undefined);
      assert.strictEqual((yield* submit(yield* write(invoice)))?.state, "sent");
      assert.strictEqual((yield* files).length, 1);
    }),
  );

  it.effect("sends a document again that ANAF says it could not take for now", () =>
    Effect.gen(function* () {
      const { files, opened, says, submit, write } = yield* connected;
      const records = yield* Effect.all([write(invoice), write({ ...invoice, number: "WS-2026-0043" })]);
      const answers = [() => unwanted("A aparut o eroare tehnica. Cod: 1234"), () => new Response("", { status: 429 })];
      yield* Effect.forEach(answers, (answer) =>
        Effect.gen(function* () {
          yield* says(({ call }) => (String.endsWith("/upload")(call) ? answer() : undefined));
          const { outcomes, rest } = yield* opened.submit(records);
          assert.deepStrictEqual(outcomes, [waiting]);
          assert.isNotNull(rest);
        }),
      );
      yield* says(() => undefined);
      yield* Effect.forEach(records, submit);
      assert.strictEqual((yield* files).length, 2);
    }),
  );

  it.effect("tells the staff what is wrong with their rights, and sends the document once that is mended", () =>
    Effect.gen(function* () {
      const { files, says, submit, write } = yield* connected;
      const record = yield* write(invoice);
      const answers = [
        () => unwanted("Nu aveti drept in SPV pentru CIF=12345674"),
        () => unwanted("Nu exista niciun CIF pentru care sa aveti drept in SPV"),
        () => new Response("", { status: 403 }),
      ];
      yield* Effect.forEach(answers, (answer) =>
        Effect.gen(function* () {
          yield* says(({ call }) => (String.endsWith("/upload")(call) ? answer() : undefined));
          const { detail, reason } = yield* failureOf(submit(record));
          assert.strictEqual(reason, "Refused");
          assert.match(detail, /SPV/u);
        }),
      );
      yield* says(({ call }) =>
        String.endsWith("/upload")(call)
          ? Response.json(
              { timestamp: "", status: 400, error: "Bad Request", message: "Lipseste cif" },
              { status: 400 },
            )
          : undefined,
      );
      const failure = yield* failureOf(submit(record));
      assert.deepStrictEqual([failure.reason, failure.detail], ["Unreachable", "ANAF says: Lipseste cif"]);
      yield* says(() => undefined);
      assert.strictEqual((yield* submit(record))?.state, "sent");
      assert.strictEqual((yield* files).length, 1);
    }),
  );

  it.effect("tells why ANAF has rejected a document after it had taken the file", () =>
    Effect.gen(function* () {
      const { files, progress, submit, work, write } = yield* connected;
      const record = yield* write(invoice);
      yield* submit(record);
      const reasons = [
        "E: validari globale SCHEMATRON eroare: [BR-RO-110]-Subdiviziunea tarii",
        "E: validari globale SCHEMATRON eroare: [BR-CO-15]-Total",
      ];
      const number = numberOf(yield* files);
      yield* work(number, ...reasons, "E: validari globale SCHEMATRON eroare: [BR-CO-15]-Total");
      assert.deepStrictEqual(yield* progress(record), refusedFor(Array.join(reasons, "\n")));

      // The same document, once what was wrong is mended.
      assert.strictEqual((yield* submit(yield* write(invoice)))?.state, "sent");
      assert.strictEqual((yield* files).length, 2);
    }),
  );

  it.effect("tells that a document was rejected also if the reasons cannot be had", () =>
    Effect.gen(function* () {
      const { files, progress, says, submit, work, write } = yield* connected;
      const record = yield* write(invoice);
      yield* submit(record);
      const number = numberOf(yield* files);
      yield* work(number, "E: eroare");
      yield* says(({ call }) =>
        String.endsWith("/descarcare")(call)
          ? trouble("S-au facut deja 10 descarcari de mesaj in cursul zilei")
          : undefined,
      );
      assert.strictEqual((yield* failureOf(progress(record))).reason, "Unreachable");
      yield* TestClock.adjust("25 hours");
      const refused = (words: string) => refusedFor(`${words} (index_incarcare ${number})`);
      assert.deepStrictEqual(yield* progress(record), refused("nok"));

      const words = "XML cu erori nepreluat de sistem";
      yield* says(({ call }) =>
        String.endsWith("/stareMesaj")(call)
          ? new Response(`<header xmlns="mfp:anaf:dgti:efactura:stareMesajFactura:v1" stare="${words}"/>`)
          : undefined,
      );
      assert.deepStrictEqual(yield* progress(record), refused(words));
    }),
  );

  it.effect("goes on asking about the others while ANAF says nothing of one", () =>
    Effect.gen(function* () {
      const { files, opened, says, submit, work, write } = yield* connected;
      const records = yield* Effect.all([write(invoice), write({ ...invoice, number: "WS-2026-0043" })]);
      yield* Effect.forEach(records, submit);
      const all = yield* files;
      const [first, second] = [numberOf(all), numberOf(all, 1)];
      yield* work(second);
      const answers = [
        () => unanswered(`Nu exista factura cu id_incarcare= ${first}`),
        () => unanswered("Nu aveti dreptul de inteorgare pentru id_incarcare= 18"),
        () => new Response('<header stare="altceva"/>'),
        () => new Response("", { status: 500 }),
        () => unanswered("S-au facut deja 100 interogari de mesaj in cursul zilei"),
      ];
      yield* Effect.forEach(answers, (answer) =>
        Effect.gen(function* () {
          yield* says(({ said }) => (said["id_incarcare"] === first ? answer() : undefined));
          const asked = Array.map(records, (record) => ({ ...record, reference: "any" }));
          const [one, two] = yield* opened.progress(Array.isReadonlyArrayNonEmpty(asked) ? asked : [asked[0]]);
          assert.strictEqual(one?.state, "sent");
          assert.deepStrictEqual(two, acceptedAs(second));
        }),
      );
    }),
  );

  it.effect("sends what the test environment has got to the real one as well", () =>
    Effect.gen(function* () {
      const { files, open, says, submit, write } = yield* connected;
      const record = yield* write(invoice);
      yield* submit(record);
      const number = numberOf(yield* files);
      const real = yield* open({ environment: "production" });
      yield* says(({ call }) =>
        String.endsWith("/listaMesajePaginatieFactura")(call)
          ? trouble("Nu exista mesaje in intervalul selectat")
          : undefined,
      );
      assert.deepStrictEqual(yield* real.progress([{ ...record, reference: number }]), [waiting]);
    }),
  );
});
