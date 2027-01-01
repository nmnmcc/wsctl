/** What national systems for invoices are told of, and what becomes of a document until they have taken it. */
import { assert, layer } from "@effect/vitest";
import {
  Array,
  Duration,
  Effect,
  Layer,
  MutableRef,
  Option,
  Redacted,
  Ref,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import { TestClock } from "effect/testing";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { InvoiceFormat, type InvoicesInFile } from "#domain/Documents";
import type { CorrectionId, CustomerId, InvoiceId } from "#domain/Ids";
import { ModuleName } from "#domain/Modules";
import { CountryCode, CurrencyCode, Email } from "#domain/Text";
import * as Failure from "#plugin/Failure";
import * as InvoiceSystem from "#plugin/InvoiceSystem";
import * as Plugin from "#plugin/Plugin";
import * as Billing from "#server/Billing";
import * as Clearing from "#server/Clearing";
import * as Connections from "#server/Connections";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Dispatches from "#server/Dispatches";
import * as Documents from "#server/documents/Documents";
import * as InvoiceFiles from "#server/documents/InvoiceFiles";
import * as InvoiceList from "#server/InvoiceList";
import * as Invoices from "#server/Invoices";
import * as Modules from "#server/Modules";
import type { ModuleError } from "#server/modules/ModuleError";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as OwnCorrections from "#server/OwnCorrections";
import * as OwnCredit from "#server/OwnCredit";
import * as PaymentLinks from "#server/PaymentLinks";
import * as Peppol from "#server/Peppol";
import { Postman } from "#server/Postman";
import * as SharedInvoices from "#server/SharedInvoices";

import { addAdmin, asAdmin } from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import { addressIn } from "../support/places.ts";
import * as World from "../support/world.ts";

const euro = CurrencyCode.make("EUR");

/** What the systems of these tests know of a document again. */
const Memory = Schema.Struct({ number: Schema.String, last: Schema.NullOr(Schema.String) });
const remembered = (memory: Schema.Json | null) => Option.getOrNull(Schema.decodeUnknownOption(Memory)(memory));

type Say = (record: Pick<InvoiceSystem.Record, "document" | "memory">) => InvoiceSystem.Outcome;

/** What the systems got, each file as often as it came, what they answer, and whether anybody is there. */
const told = MutableRef.make<ReadonlyArray<string>>([]);
const looked = MutableRef.make<ReadonlyArray<string>>([]);
const answer = MutableRef.make<Say>(() => ({ state: "waiting" }));
const trouble = MutableRef.make<Effect.Effect<void, ModuleError>>(Effect.void);
const pause = MutableRef.make<Duration.Duration | null>(null);

const numberOf = ({ memory }: Pick<InvoiceSystem.Record, "memory">) => remembered(memory)?.number ?? "";
const taking: Say = (record) => ({
  state: "accepted",
  registered: `STATE-${numberOf(record)}`,
  mark: {
    code: `https://state.example/${numberOf(record)}`,
    above: "",
    below: "Checked",
    isOnTop: false,
    facts: [{ label: "State number", value: `STATE-${numberOf(record)}` }],
  },
});
const working: Say = (record) => ({ state: "sent", reference: `ref-${numberOf(record)}` });
const refusing: Say = () => ({ state: "refused", detail: "450: P_15 is wrong." });

const there = Effect.suspend(() => MutableRef.get(trouble));

const systemOf = (nature: InvoiceSystem.Nature) =>
  InvoiceSystem.make({
    ...nature,
    settings: Schema.Struct({}),
    open: () =>
      Effect.succeed({
        trial: there,
        write: (document, { last, refused, taken }) => {
          if (document.reference === "odd") {
            return Failure.refused("The invoice has no reference that is right.");
          }
          if (!document.buyer.isCompany) return Effect.succeed(null);
          const { number } = document;
          const after = Array.join(
            Array.map(taken, (one) => one.registered ?? "?"),
            ",",
          );
          return Effect.succeed({
            content: `<document number="${number}" after="${after}" try="${refused.length}"/>`,
            memory: { number, last: remembered(last)?.number ?? null },
            until: CalendarDate.make("2025-01-20"),
            mark: nature.isAwaited
              ? null
              : { code: "https://chain.example", above: "", below: "", isOnTop: true, facts: [] },
          });
        },
        submit: (records) =>
          Effect.map(there, () => {
            MutableRef.update(told, Array.appendAll(Array.map(records, Struct.get("content"))));
            return { outcomes: Array.map(records, MutableRef.get(answer)), rest: MutableRef.get(pause) };
          }),
        progress: (records) =>
          Effect.map(there, () => {
            MutableRef.update(looked, Array.appendAll(Array.map(records, Struct.get("reference"))));
            return Array.map(records, MutableRef.get(answer));
          }),
        inbox: null,
      }),
  });

const state = Plugin.make({
  name: "state",
  texts: {
    en: {
      about: "Two states.",
      invoiceSystems: {
        office: { label: "Office", about: "It gives numbers.", settings: {} },
        chain: { label: "Chain", about: "It wants to know of everything.", settings: {} },
      },
    },
  },
  provides: {
    invoiceSystems: {
      office: systemOf({
        country: CountryCode.make("DE"),
        currency: euro,
        isAwaited: true,
        isChained: false,
        isAddressed: true,
        most: 2,
      }),
      chain: systemOf({
        country: CountryCode.make("FR"),
        currency: euro,
        isAwaited: false,
        isChained: true,
        isAddressed: false,
        most: 2,
      }),
    },
  },
});

/** A company in a country whose system is in use, and that has taxes. */
const companyIn = Effect.fnUntraced(function* (country: string, rules: Parameters<typeof World.setRules>[0] = {}) {
  MutableRef.set(told, []);
  MutableRef.set(looked, []);
  MutableRef.set(answer, taking);
  MutableRef.set(trouble, Effect.void);
  MutableRef.set(pause, null);
  yield* operation(
    Writer.use((writer) => writer.insert(tables.currencies).values({ code: euro, decimals: 2, rate: 1 })),
  );
  yield* World.setRules({ companyAddress: addressIn(country), companyTaxId: "DE123456789", taxes: true, ...rules });
  yield* World.addTax(null, 19_000);
  yield* Effect.forEach(["office", "chain"], (name) =>
    Modules.save("invoiceSystem", { name, enabled: true, settings: {} }),
  );
  yield* addAdmin("Ada", [], { notices: { einvoices: "now" } });
});

const buyer = (values: Parameters<typeof World.addCustomer>[1] = {}) =>
  World.addCustomer("Grete Weiß", { currency: euro, company: "Weiß GmbH", address: addressIn("AT"), ...values });

const invoice = (id: CustomerId) =>
  World.onAccount(
    id,
    Invoices.raise({
      lines: [{ kind: "manual", description: "Work", amount: Amount.make(100_00), taxable: true, taxClassId: null }],
      due: CalendarDate.make("2025-01-29"),
      owed: true,
    }),
  );
const numberNow = (id: InvoiceId) => Effect.map(World.invoiceNow(id), ({ number }) => number ?? "");

const creditNote = (id: InvoiceId, amount: number) =>
  Effect.gen(function* () {
    const { lines } = yield* inquiry(Billing.staffView(id));
    return yield* operation(
      Billing.withOwnerOf(id)(
        Billing.credit(id, {
          lines: Array.map(lines, (line) => ({ id: line.id, amount: Amount.make(amount) })),
          reason: "Not delivered",
          time: null,
          notify: false,
        }),
      ),
    );
  });

/** What the clock does every minute, with the jobs that it orders. */
const minute = Effect.gen(function* () {
  yield* Clearing.orderDue;
  yield* World.work;
});
const later = (time: Duration.Input) => Effect.andThen(TestClock.adjust(time), minute);

const clearances = (id: InvoiceId) => Effect.map(inquiry(Billing.staffView(id)), Struct.get("clearances"));
/** How it stands with the documents of an invoice, in short. */
const standing = (id: InvoiceId) =>
  Effect.map(
    clearances(id),
    Array.map(({ isHeld, kind, state: now }) => `${kind} ${now}${isHeld ? " held" : ""}`),
  );
const sheetOf = <E, R>(pdf: Effect.Effect<{ readonly content: Uint8Array }, E, R>) =>
  Effect.flatMap(inquiry(pdf), ({ content }) =>
    Effect.map(
      Effect.orDie(Schema.decodeEffect(World.Printed)(new TextDecoder().decode(content))),
      ({ sheets }) => sheets[0],
    ),
  );
const numbersIn = <E, R>(file: Effect.Effect<Stream.Stream<Uint8Array>, E, R>) =>
  Effect.flatMap(inquiry(file), (content) =>
    Stream.mkUint8Array(content).pipe(
      Effect.flatMap((bytes) => Schema.decodeEffect(World.Printed)(new TextDecoder().decode(bytes))),
      Effect.orDie,
      Effect.map(({ sheets }) => Array.map(sheets, Struct.get("number"))),
    ),
  );
/** The end of a link in a text. */
const tokenIn = (text: string, page: string) =>
  Redacted.make(new RegExp(`/${page}/([^\\s"]+)`, "u").exec(text)?.[1] ?? "");

/** What has to be known of whoever sells and whoever buys before an e-invoice goes through Peppol. */
const sellsByPeppol = {
  companyName: "Beispiel GmbH",
  companyEmail: "rechnung@beispiel.example",
  invoiceContact: "Buchhaltung",
  companyPhone: "+49 30 1234567",
  bankAccount: "DE02120300000000202051",
  bankCode: "BYLADEM1001",
  peppolId: { scheme: "9930", value: "DE123456789" },
} as const;
const buysByPeppol = {
  receiving: {
    format: "peppol",
    leitwegId: null,
    reference: "PO-2026-17",
    peppolId: { scheme: "9914", value: "ATU12345678" },
    systemAddress: "",
  },
} as const;

const ownPdf = (customer: CustomerId, id: InvoiceId) => ofAccount(customer)(Documents.ownInvoicePdf(id));

/** The mails go with the files that they have, as in the program. */
const world = Postman.layer.pipe(
  Layer.provideMerge(Documents.enclosures),
  Layer.provideMerge(World.layer),
  Layer.provide(Layer.succeed(World.Others, [state])),
);
const states = layer(world, { buildPerTest: true });

states("A system that gives numbers", (test) => {
  test.effect("has a document before its customer, who gets it with the number", () =>
    Effect.gen(function* () {
      yield* companyIn("DE");
      const { id: customer } = yield* buyer();
      const { id } = yield* invoice(customer);
      const number = yield* numberNow(id);
      MutableRef.set(answer, working);
      yield* minute;
      yield* World.onAccount(customer, Billing.resend(id));
      yield* minute;
      assert.deepStrictEqual(MutableRef.get(told), [`<document number="${number}" after="" try="0"/>`]);

      // It works on it. Staff see it, and the customer only that there is an invoice to pay.
      assert.deepStrictEqual(yield* standing(id), ["invoice sent held"]);
      assert.strictEqual((yield* clearances(id))[0]?.mails, 1);
      assert.deepStrictEqual(yield* Post.letters, []);
      World.isWith(yield* Effect.flip(inquiry(ownPdf(customer, id))), { rule: "document_held" });
      World.isWith(yield* Effect.flip(inquiry(ofAccount(customer)(Documents.ownInvoicesPdf({ invoices: [id] })))), {
        rule: "document_held",
      });
      assert.isTrue((yield* inquiry(ofAccount(customer)(Billing.view(id)))).isHeld);
      assert.isNull((yield* sheetOf(Documents.invoicePdf(id)))?.stamp);

      MutableRef.set(answer, taking);
      yield* later("1 minute");
      assert.deepStrictEqual(MutableRef.get(looked), [`ref-${number}`]);
      assert.deepStrictEqual(yield* standing(id), ["invoice accepted"]);
      World.isWith((yield* clearances(id))[0], { registered: `STATE-${number}`, mails: 0, isUnsettled: false });
      const sheet = yield* sheetOf(ownPdf(customer, id));
      World.isWith(sheet?.stamp ?? undefined, { code: `https://state.example/${number}`, isOnTop: false });
      assert.deepInclude(sheet?.facts, { label: "State number", value: `STATE-${number}` });
      const { enclosures } = yield* Post.onlyLetter;
      assert.include(new TextDecoder().decode(enclosures[0]?.content), `STATE-${number}`);
      // Nothing is told or asked twice.
      yield* later("1 day");
      assert.lengthOf(MutableRef.get(told), 1);
      assert.lengthOf(MutableRef.get(looked), 1);
    }),
  );

  test.effect("keeps a document back on every way that leads out of here, until it has taken it", () =>
    Effect.gen(function* () {
      yield* companyIn("DE", sellsByPeppol);
      const { id: customer } = yield* buyer(buysByPeppol);
      const taken = yield* invoice(customer);
      yield* minute;
      const free = yield* numberNow(taken.id);
      MutableRef.set(answer, working);
      const { id } = yield* invoice(customer);
      const number = yield* numberNow(id);
      yield* minute;

      const { url } = yield* World.onAccount(
        customer,
        PaymentLinks.share({
          invoices: [taken.id, id],
          recipient: null,
          note: "",
          days: 60,
          language: "en",
          isEnclosed: false,
        }),
      );
      const payer = tokenIn(url, "pay");
      const ofOwner = ofAccount(customer);
      const inFile = (format: InvoiceFormat, wanted: InvoicesInFile = { invoices: [id] }) =>
        InvoiceFiles.file({ ...wanted, format }, "others", { language: "en", timeZone: null });
      const ways = [
        Effect.asVoid(ownPdf(customer, id)),
        Effect.asVoid(ofOwner(Documents.ownInvoiceXml(id, "ubl"))),
        Effect.asVoid(ofOwner(Documents.ownInvoicesPdf({ invoices: [id] }))),
        Effect.asVoid(Documents.sharedInvoicePdf(payer, id)),
        Effect.asVoid(Documents.sharedInvoiceXml(payer, id, "ubl")),
        ...Array.map(InvoiceFormat.literals, (format) => Effect.asVoid(inFile(format))),
      ];
      yield* Effect.forEach(ways, (way) =>
        Effect.map(Effect.flip(inquiry(way)), (error) => World.isWith(error, { rule: "document_held" })),
      );
      const together = [
        Effect.map(ofOwner(Documents.ownInvoicesPdf({ invoices: [taken.id, id] })), ({ content }) =>
          Stream.succeed(content),
        ),
        Effect.map(Documents.sharedPdf(payer), ({ content }) => Stream.succeed(content)),
        Effect.map(inFile("pdf", { customerId: customer }), Struct.get("content")),
      ];
      const inAll = Effect.forEach(together, numbersIn);
      assert.deepStrictEqual(yield* inAll, [[free], [free], [free]]);
      // Staff have it at once.
      assert.strictEqual(yield* inquiry(InvoiceFiles.count({ customerId: customer }, "staff")), 2);

      yield* operation(
        Dispatches.setMonthly({
          invoices: { customerId: null, gateway: null, status: null, corrections: false, format: "pdf" },
          recipients: [Email.make("adviser@example.com")],
        }),
      ).pipe(asAdmin(yield* addAdmin("Grace")));
      yield* World.setDay("2025-02-01");
      yield* Post.clear;
      yield* Dispatches.order;
      yield* World.work;
      const { text } = yield* Post.onlyLetter;
      const adviser = tokenIn(text, "invoice-files");
      const month = Effect.map(SharedInvoices.file(adviser), Struct.get("content"));
      World.isWith(yield* inquiry(SharedInvoices.look(adviser)), { documents: 1, awaited: 1 });
      assert.deepStrictEqual(yield* numbersIn(month), [free]);

      MutableRef.set(answer, taking);
      yield* later("1 day");
      yield* Effect.forEach(ways, (way) => inquiry(way), { discard: true });
      assert.deepStrictEqual(yield* inAll, Array.replicate([free, number], 3));
      World.isWith(yield* inquiry(SharedInvoices.look(adviser)), { documents: 2, awaited: 0 });
      assert.deepStrictEqual(yield* numbersIn(month), [free, number]);
    }),
  );

  test.effect("has a document before it goes through Peppol", () =>
    Effect.gen(function* () {
      yield* companyIn("DE", sellsByPeppol);
      yield* Modules.save("accessPoint", {
        name: "einvoicebe",
        enabled: true,
        settings: { apiKey: Redacted.make("api-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d") },
      });
      MutableRef.set(answer, working);
      const { id: customer } = yield* buyer(buysByPeppol);
      const { id } = yield* invoice(customer);
      yield* minute;
      yield* creditNote(id, 10_00);
      yield* minute;
      const handed = World.Outside.use(({ peppol }) => Effect.map(Ref.get(peppol), Array.length));
      const progress = Effect.map(inquiry(Peppol.deliveriesOf(id)), Array.map(Struct.get("state")));
      assert.deepStrictEqual(yield* progress, ["waiting", "waiting"]);
      assert.strictEqual(yield* handed, 0);
      // The files of the notes wait like their documents, also in what others get of a month.
      const notes = yield* Database.use(({ read }) => read.query.corrections.findMany({ columns: { id: true } }));
      const file = Effect.forEach(notes, (note) =>
        inquiry(ofAccount(customer)(Documents.ownCorrectionXml(note.id, "ubl"))),
      );
      const all: InvoicesInFile = { customerId: customer, corrections: "yes" };
      const forStaff = inquiry(InvoiceFiles.count(all, "staff"));
      const forOthers = inquiry(InvoiceFiles.count(all, "others"));
      World.isWith(yield* Effect.flip(file), { rule: "document_held" });
      assert.deepStrictEqual([yield* forStaff, yield* forOthers], [2, 0]);

      MutableRef.set(answer, taking);
      yield* later("2 minutes");
      yield* minute;
      yield* minute;
      assert.deepStrictEqual(yield* progress, ["transit", "transit"]);
      assert.strictEqual(yield* handed, 2);
      assert.lengthOf(yield* file, 1);
      assert.strictEqual(yield* forOthers, 2);
    }),
  );

  test.effect("is asked less and less often about what takes it long", () =>
    Effect.gen(function* () {
      yield* companyIn("DE");
      MutableRef.set(answer, working);
      const { id: customer } = yield* buyer();
      yield* invoice(customer);
      yield* minute;
      yield* Effect.forEach(Array.range(1, 64), () => later("1 minute"), { discard: true });
      assert.lengthOf(MutableRef.get(looked), 7);
      yield* Effect.forEach(Array.range(1, 48), () => later("1 hour"), { discard: true });
      assert.isBelow(MutableRef.get(looked).length, 20);
      assert.lengthOf(MutableRef.get(told), 1);
    }),
  );

  test.effect("gets the same file again until it answers", () =>
    Effect.gen(function* () {
      yield* companyIn("DE");
      const { id: customer } = yield* buyer();
      const { id } = yield* invoice(customer);
      MutableRef.set(trouble, Failure.unreachable("Closed for the night."));
      yield* minute;
      assert.deepStrictEqual(yield* standing(id), ["invoice waiting held"]);
      // What the settings say by now is no matter for a file that was written.
      yield* World.setRules({ companyAddress: addressIn("DE"), companyTaxId: "DE999999999", taxes: true });
      MutableRef.set(trouble, Effect.void);
      yield* later("7 hours");
      assert.deepStrictEqual(yield* standing(id), ["invoice accepted"]);
      const [cleared] = yield* Database.use(({ read }) => read.query.clearances.findMany());
      assert.strictEqual(cleared?.document.seller.taxId, "DE123456789");
    }),
  );

  test.effect("hears of a note only after its invoice", () =>
    Effect.gen(function* () {
      yield* companyIn("DE");
      const { id: customer } = yield* buyer();
      const { id } = yield* invoice(customer);
      MutableRef.set(answer, working);
      yield* minute;
      yield* creditNote(id, 10_00);
      yield* creditNote(id, 20_00);
      yield* minute;
      assert.deepStrictEqual(yield* standing(id), [
        "invoice sent held",
        "credit_note waiting held",
        "credit_note waiting held",
      ]);
      const { corrections } = yield* World.invoiceNow(id).pipe(
        Effect.andThen(Database.use(({ read }) => read.query.corrections.findMany({ orderBy: { id: "asc" } }))),
        Effect.map((found) => ({ corrections: found })),
      );
      const own = (note: CorrectionId) => inquiry(ofAccount(customer)(Documents.ownCorrectionPdf(note)));
      const [note] = corrections;
      assert(note !== undefined);
      World.isWith(yield* Effect.flip(own(note.id)), { rule: "document_held" });
      assert.isTrue((yield* inquiry(ofAccount(customer)(OwnCorrections.view(note.id)))).isHeld);

      MutableRef.set(answer, taking);
      yield* later("2 minutes");
      yield* minute;
      assert.deepStrictEqual(yield* standing(id), ["invoice accepted", "credit_note accepted", "credit_note accepted"]);
      const number = yield* numberNow(id);
      assert.deepStrictEqual(Array.map(MutableRef.get(told), String.replace(/^.*after="(.*?)".*$/u, "$1")), [
        "",
        `STATE-${number}`,
        `STATE-${number},STATE-${note.number}`,
      ]);
      yield* own(note.id);
    }),
  );

  test.effect("can refuse a document, which staff have told again", () =>
    Effect.gen(function* () {
      yield* companyIn("DE");
      const { id: customer } = yield* buyer();
      const { id } = yield* invoice(customer);
      yield* World.onAccount(customer, Billing.resend(id));
      yield* creditNote(id, 10_00);
      MutableRef.set(answer, refusing);
      yield* minute;
      // The customer never got the invoice, and there is nothing that the note could correct at the system.
      assert.deepStrictEqual(yield* standing(id), ["invoice refused held", "credit_note refused"]);
      const [first, note] = yield* clearances(id);
      assert(first !== undefined && note !== undefined);
      World.isWith(first, { detail: "450: P_15 is wrong.", isUnsettled: true });
      World.isWith(note, { detail: null, isUnsettled: false });
      const letter = yield* Post.onlyLetter;
      assert.include(letter.text, "450: P_15 is wrong.");
      assert.include(letter.text, "Rejected");

      const refused = InvoiceList.list({ status: "refused" }).pipe(
        inquiry,
        Effect.map(({ entries }) => Array.map(entries, (entry) => entry.id)),
        asAdmin(yield* addAdmin("Eva")),
      );
      assert.deepStrictEqual(yield* refused, [id]);
      const counted = Effect.map(inquiry(InvoiceList.sums({})), ({ counts }) => counts.refused);
      assert.strictEqual(yield* counted, 1);
      World.isWith(yield* Effect.flip(operation(Clearing.again(note.id))), { rule: "document_awaits_invoice" });

      MutableRef.set(answer, taking);
      yield* operation(Clearing.again(first.id));
      yield* minute;
      yield* minute;
      assert.deepStrictEqual(yield* standing(id), [
        "invoice refused",
        "credit_note refused",
        "invoice accepted",
        "credit_note accepted",
      ]);
      assert.include(MutableRef.get(told)[1], 'try="1"');
      assert.deepStrictEqual(yield* refused, []);
      // The mail that waited has gone, and nobody tells anything again of what is settled.
      assert.lengthOf(yield* Post.letters, 2);
      World.isWith(yield* Effect.flip(operation(Clearing.again(first.id))), { rule: "document_cleared" });
    }),
  );

  test.effect("can have got a document from somebody by hand", () =>
    Effect.gen(function* () {
      yield* companyIn("DE");
      const { id: customer } = yield* buyer();
      const { id } = yield* invoice(customer);
      yield* creditNote(id, 10_00);
      MutableRef.set(answer, refusing);
      yield* minute;
      const [first] = yield* clearances(id);
      assert(first !== undefined);
      MutableRef.set(answer, taking);
      yield* operation(Clearing.elsewhere(first.id, { registered: "BY-HAND-1" }));
      yield* minute;
      assert.deepStrictEqual(yield* standing(id), ["invoice accepted", "credit_note refused", "credit_note accepted"]);
      assert.include(MutableRef.get(told)[1], 'after="BY-HAND-1"');
      World.isWith(yield* Effect.flip(operation(Clearing.elsewhere(first.id, { registered: "2" }))), {
        rule: "document_cleared",
      });
    }),
  );

  test.effect("refuses for the driver what cannot be written, with the file that there is not", () =>
    Effect.gen(function* () {
      yield* companyIn("DE");
      const receiving = { format: null, leitwegId: null, reference: "odd", peppolId: null, systemAddress: "" };
      const { id: customer } = yield* buyer({ receiving });
      const { id } = yield* invoice(customer);
      yield* minute;
      const [first] = yield* clearances(id);
      World.isWith(first, { state: "refused", hasFile: false, isHeld: true });
      assert.include(first?.detail, "no reference that is right");
      assert.deepStrictEqual(MutableRef.get(told), []);
    }),
  );

  test.effect("hears nothing of private buyers, of credit, and of companies elsewhere", () =>
    Effect.gen(function* () {
      yield* companyIn("DE");
      const { id: person } = yield* buyer({ company: "" });
      const { id } = yield* invoice(person);
      assert.deepStrictEqual(yield* standing(id), ["invoice waiting held"]);
      yield* minute;
      assert.deepStrictEqual(yield* standing(id), []);
      yield* inquiry(ownPdf(person, id));

      const { id: customer } = yield* buyer();
      const topUp = yield* World.onAccount(customer, OwnCredit.buy({ amount: Amount.make(50_00) }));
      yield* minute;
      assert.deepStrictEqual(yield* standing(topUp), []);

      yield* World.setRules({ companyAddress: addressIn("AT"), companyTaxId: "ATU12345678", taxes: true });
      const { id: abroad } = yield* invoice(customer);
      yield* minute;
      assert.deepStrictEqual(yield* standing(abroad), []);
      assert.deepStrictEqual(MutableRef.get(told), []);
    }),
  );

  test.effect("needs to know who buys and who sells before anything is issued", () =>
    Effect.gen(function* () {
      yield* companyIn("DE");
      const { id: nowhere } = yield* buyer({ address: null });
      World.isWith(yield* Effect.flip(invoice(nowhere)), { rule: "einvoice_buyer_address" });
      yield* World.setRules({ companyAddress: addressIn("DE"), taxes: true });
      const { id: customer } = yield* buyer();
      World.isWith(yield* Effect.flip(invoice(customer)), { rule: "einvoice_seller_tax_id" });
    }),
  );
});

states("A system that wants to know of everything", (test) => {
  test.effect("gets the documents in their order, each with what was before it, and no customer waits for it", () =>
    Effect.gen(function* () {
      yield* companyIn("FR");
      const { id: customer } = yield* buyer();
      const first = yield* invoice(customer);
      const second = yield* invoice(customer);
      yield* creditNote(first.id, 10_00);
      MutableRef.set(trouble, Failure.unreachable("Closed for the night."));
      yield* minute;
      // Nobody has answered yet, and all is written.
      assert.deepStrictEqual(yield* standing(first.id), ["invoice waiting", "credit_note waiting"]);
      const sheet = yield* sheetOf(ownPdf(customer, first.id));
      World.isWith(sheet?.stamp ?? undefined, { code: "https://chain.example", isOnTop: true });
      const written = yield* Database.use(({ read }) =>
        read.query.clearances.findMany({ orderBy: { writtenAt: "asc", id: "asc" } }),
      );
      assert.deepStrictEqual(
        Array.map(written, ({ memory }) => remembered(memory)?.last),
        [null, yield* numberNow(first.id), yield* numberNow(second.id)],
      );
      MutableRef.set(trouble, Effect.void);
      yield* later("7 hours");
      // No more than two go at once.
      assert.lengthOf(MutableRef.get(told), 3);
      assert.deepStrictEqual(yield* standing(first.id), ["invoice accepted", "credit_note accepted"]);
    }),
  );

  test.effect("rests between two messages if it wants to, and hears of a note for what it has refused", () =>
    Effect.gen(function* () {
      yield* companyIn("FR");
      const { id: customer } = yield* buyer();
      const { id } = yield* invoice(customer);
      MutableRef.set(answer, refusing);
      MutableRef.set(pause, Duration.minutes(10));
      yield* minute;
      yield* creditNote(id, 10_00);
      yield* minute;
      assert.lengthOf(MutableRef.get(told), 1);
      MutableRef.set(answer, taking);
      yield* later("11 minutes");
      assert.lengthOf(MutableRef.get(told), 2);
      assert.deepStrictEqual(yield* standing(id), ["invoice refused", "credit_note accepted"]);
    }),
  );

  test.effect("says on the page of its connection what it has got", () =>
    Effect.gen(function* () {
      yield* companyIn("FR");
      const { id: customer } = yield* buyer();
      yield* invoice(customer);
      yield* minute;
      MutableRef.set(answer, refusing);
      yield* invoice(customer);
      yield* minute;
      const { standing: known } = yield* inquiry(Connections.account("invoiceSystem", ModuleName.make("chain"))).pipe(
        asAdmin(yield* addAdmin("Eva")),
      );
      World.isWith(known?.submitted ?? undefined, { waiting: 0, failed: 1, entered: 1 });
      assert.deepStrictEqual(Array.map(known?.submitted?.latest ?? [], Struct.get("state")), ["failed", "entered"]);
    }),
  );
});
