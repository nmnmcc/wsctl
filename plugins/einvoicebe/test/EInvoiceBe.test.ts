import { assert, layer } from "@effect/vitest";
import { database, json, open as play, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Option, Record, type Schema, Stream, String } from "effect";

import { einvoicebe } from "../src/EInvoiceBe.ts";

const key = "api-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d";

/** e-invoice.be, answering with `answer`. */
const open = (answer: (received: Received) => Reply) =>
  Effect.map(play(einvoicebe, { apiKey: key }, answer), ({ opened: accessPoint, ...asked }) => ({
    accessPoint,
    ...asked,
  }));

const route = {
  sender: { scheme: "0208", value: "1018265814" },
  receiver: { scheme: "0204", value: "04011000-1234512345-06" },
};

/** A document in the list of what has arrived. */
const item = (id: string, day: string) => ({ id, created_at: `${day}T09:15:42.118000Z`, state: "RECEIVED" });

layer(database())("e-invoice.be", (it) => {
  it.effect("hands a document over as a file, and sends it from and to the Peppol IDs given", () =>
    Effect.gen(function* () {
      const { accessPoint, calls, received } = yield* open(({ url }) =>
        url.pathname === "/api/documents/ubl"
          ? json({ id: "doc-4f8a2c6e", state: "DRAFT", created_at: "2026-12-21T10:00:00Z" }, 201)
          : json({ id: "doc-4f8a2c6e", state: "TRANSIT", created_at: "2026-12-21T10:00:00Z" }),
      );
      const reference = yield* accessPoint.upload("<Invoice>Müller &amp; Co</Invoice>");
      assert.strictEqual(reference, "doc-4f8a2c6e");
      yield* accessPoint.send(reference, route);
      assert.deepStrictEqual(yield* calls, ["POST /api/documents/ubl", "POST /api/documents/doc-4f8a2c6e/send"]);
      const [uploaded, sent] = yield* received;
      assert(uploaded !== undefined && sent !== undefined);
      assert.strictEqual(uploaded.url.origin, "https://api.e-invoice.be");
      assert.isTrue(uploaded.isVerified);
      assert.strictEqual(uploaded.headers["authorization"], `Bearer ${key}`);
      assert.include(uploaded.body, 'name="file"; filename="document.xml"');
      assert.include(uploaded.body, "<Invoice>Müller &amp; Co</Invoice>");
      assert.deepStrictEqual(Record.fromEntries(sent.url.searchParams), {
        sender_peppol_scheme: "0208",
        sender_peppol_id: "1018265814",
        receiver_peppol_scheme: "0204",
        receiver_peppol_id: "04011000-1234512345-06",
      });
    }),
  );

  it.effect("takes a send of what is on its way already as done, so that nothing arrives twice", () =>
    Effect.gen(function* () {
      const { accessPoint } = yield* open(() => json({ detail: "Document is not in draft state" }, 405));
      yield* accessPoint.send("doc-1", route);
    }),
  );

  it.effect("tells what has become of a document", () =>
    Effect.gen(function* () {
      const states: Readonly<Record<string, string>> = {
        "doc-1": "DRAFT",
        "doc-2": "TRANSIT",
        "doc-3": "SENT",
        "doc-4": "FAILED",
      };
      const { accessPoint } = yield* open(({ url }) => {
        const id = Option.getOrElse(Array.last(String.split(url.pathname, "/")), () => "");
        return json({ id, state: states[id] ?? "RECEIVED", created_at: "2026-12-21T10:00:00Z" });
      });
      assert.deepStrictEqual(yield* Effect.forEach(Record.keys(states), accessPoint.progress), [
        { state: "waiting" },
        { state: "transit" },
        { state: "delivered" },
        { state: "failed", detail: null },
      ]);
    }),
  );

  it.effect("says no in its own words, and is asked again when it is busy", () =>
    Effect.gen(function* () {
      const answers: ReadonlyArray<readonly [Reply, string, string]> = [
        [json({ detail: "Document UBL is not validated yet" }, 400), "Refused", "Document UBL is not validated yet"],
        [
          json({ detail: [{ type: "missing", loc: ["body", "file"], msg: "Field required" }] }, 422),
          "Refused",
          "Field required",
        ],
        [json({ detail: "Invalid API key" }, 401), "Refused", "e-invoice.be does not accept the API key."],
        [
          json({ detail: "Too many requests, please try again later." }, 429),
          "Unreachable",
          "Too many requests, please try again later.",
        ],
        [{ status: 500, body: "<html>" }, "Unreachable", "The answer has the status 500."],
      ];
      for (const [answer, reason, detail] of answers) {
        const { accessPoint } = yield* open(() => answer);
        const error = yield* Effect.flip(accessPoint.upload("<Invoice/>"));
        assert.deepStrictEqual([error.reason, error.detail], [reason, detail]);
      }
    }),
  );

  it.effect("puts no name into an address that is not one", () =>
    Effect.gen(function* () {
      const { accessPoint, calls } = yield* open(() => json({ id: "../me", state: "DRAFT" }, 201));
      const error = yield* Effect.flip(accessPoint.upload("<Invoice/>"));
      assert.strictEqual(error.reason, "Unreachable");
      assert.deepStrictEqual(yield* calls, ["POST /api/documents/ubl"]);
    }),
  );

  it.effect("names what has arrived since a day, however many pages that are, and each once", () =>
    Effect.gen(function* () {
      const pages = [
        [item("doc-4", "2026-12-20"), item("doc-3", "2026-12-19")],
        // Another one has arrived in between.
        [item("doc-3", "2026-12-19"), item("doc-2", "2026-12-18"), item("doc-1", "2026-12-01")],
        [item("doc-0", "2026-11-30")],
      ];
      const { accessPoint, calls } = yield* open(({ url }) => {
        const page = Number(url.searchParams.get("page"));
        return json({ items: pages[page - 1] ?? [], total: 6, page, has_next_page: page < 3 });
      });
      const since = DateTime.makeUnsafe("2026-12-18T00:00:00Z");
      assert.deepStrictEqual(yield* accessPoint.inbox?.arrived(since) ?? Effect.succeed([]), [
        "doc-4",
        "doc-3",
        "doc-2",
      ]);
      assert.lengthOf(yield* calls, 2);
    }),
  );

  /** Reads one document, whose files lie on another server. */
  const fetched = Effect.fnUntraced(function* (document: Schema.Json, attachments: Reply) {
    const { accessPoint, received } = yield* open(({ url }) => {
      if (url.origin !== "https://api.e-invoice.be") return { status: 200, body: `content of ${url.pathname}` };
      if (String.endsWith("/ubl")(url.pathname))
        return json({ id: "ubl-1", file_name: "invoice.xml", signed_url: "https://files.example/invoice?key=1" });
      return String.endsWith("/attachments")(url.pathname) ? attachments : json(document);
    });
    const one = yield* accessPoint.inbox?.fetched("doc-1") ?? Effect.die("It has an inbox.");
    const files = yield* Effect.forEach(one.files, ({ content, name }) =>
      Effect.map(Stream.mkString(Stream.decodeText(content)), (text) => [name, text]),
    );
    return { one, files, received: yield* received };
  });
  const invoice = {
    id: "doc-1",
    created_at: "2026-10-01T09:15:42.118000Z",
    document_type: "INVOICE",
    state: "RECEIVED",
    invoice_id: "INV-2026-001",
    invoice_date: "2026-10-01",
    due_date: "2026-10-31",
    currency: "EUR",
    vendor_name: "Rack BV",
    vendor_tax_id: "BE1018265814",
    customer_name: "Example BV",
    customer_tax_id: "BE0123456749",
    invoice_total: "1210.00",
  };

  it.effect("takes what a supplier has sent as it came, and gives its key to no other server", () =>
    Effect.gen(function* () {
      const { files, one, received } = yield* fetched(
        invoice,
        json([{ id: "doc-att-1", file_name: "terms.pdf", file_url: "https://files.example/terms?key=2" }]),
      );
      assert.deepStrictEqual(files, [
        ["invoice.xml", "content of /invoice"],
        ["terms.pdf", "content of /terms"],
      ]);
      assert.strictEqual(one.kind, "invoice");
      assert.strictEqual(one.number, "INV-2026-001");
      assert.deepStrictEqual(one.supplier, { name: "Rack BV", taxId: "BE1018265814" });
      assert.deepStrictEqual([one.issuedOn, one.dueOn], ["2026-10-01", "2026-10-31"]);
      assert.deepStrictEqual<unknown>(one.total, { amount: 121_000, currency: { code: "EUR", decimals: 2 } });
      const elsewhere = Array.filter(received, ({ url }) => url.origin !== "https://api.e-invoice.be");
      assert.lengthOf(elsewhere, 2);
      assert.isTrue(Array.every(elsewhere, ({ headers }) => headers["authorization"] === undefined));
    }),
  );

  it.effect("names the buyer of what a buyer has written for the company, and needs no files beside it", () =>
    Effect.gen(function* () {
      const { files, one } = yield* fetched(
        { ...invoice, document_type: "SELFBILLING_CREDIT_NOTE", due_date: null, customer_tax_id: null },
        json({ detail: "Document attachments not found" }, 404),
      );
      assert.lengthOf(files, 1);
      assert.strictEqual(one.kind, "credit_note");
      assert.deepStrictEqual([one.supplier, one.dueOn], [{ name: "Example BV", taxId: null }, null]);
    }),
  );

  it.effect("is tried with the company of the key", () =>
    Effect.gen(function* () {
      const working = yield* open(() => json({ name: "Example BV", peppol_ids: ["0208:1018265814"] }));
      yield* working.accessPoint.trial;
      assert.deepStrictEqual(yield* working.calls, ["GET /api/me/"]);
      const refused = yield* open(() => json({ detail: "Invalid API key" }, 401));
      assert.strictEqual((yield* Effect.flip(refused.accessPoint.trial)).reason, "Refused");
    }),
  );
});
