import { assert, layer } from "@effect/vitest";
import { Domain, Failure, Ids, type InvoiceSystem, Mailbox } from "@nmnmcc/wsctl/plugin";
import { correspond, database, first, open } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, type Duration, Effect, Schema, String } from "effect";
import { TestClock } from "effect/testing";

import { sdi } from "../src/Sdi.ts";
import { american, company, creditNote, invoice, person } from "./documents.ts";

const settings = {
  fiscalCode: "01234567890",
  regime: "RF01",
  oneStopShop: false,
  rea: "",
  sdiAddress: "sdi01@pec.fatturapa.it",
  address: "Esempio@pec.example.it",
  username: "",
  password: "pass word",
  smtpHost: "smtp.example.it",
  imapHost: "imap.example.it",
};

const clearance = Ids.ClearanceId.make("019b3a5e-0000-7000-8000-00000000002a");

const Memory = Schema.Struct({ name: Schema.String, hash: Schema.String, order: Schema.Int });
const known = Schema.decodeUnknownEffect(Memory);

const file = (name: string, text: string) => ({
  name,
  type: "application/xml",
  content: new TextEncoder().encode(text),
});

/** What the providers say of a mail, as RFC 6109 describes it. */
const certificate = (kind: string, sender: string) =>
  file(
    "daticert.xml",
    `<?xml version="1.0" encoding="UTF-8"?><postacert tipo="${kind}" errore="nessuno"><intestazione><mittente>${sender}</mittente><destinatari tipo="certificato">esempio@pec.example.it</destinatari><risposte>${sender}</risposte><oggetto>Ricevuta</oggetto></intestazione></postacert>`,
  );

interface Envelope {
  readonly kind?: string;
  readonly sender?: string;
  readonly from?: string;
}

/** A mail in the envelope of its providers. */
const delivered = (
  files: Mailbox.Mail["files"],
  { from = "sdi27@pec.fatturapa.it", kind = "posta-certificata", sender = from }: Envelope = {},
): Mailbox.Mail => ({
  headers: [
    { name: "x-trasporto", value: kind },
    { name: "from", value: `"Per conto di: ${from}" <posta-certificata@pec.example.org>` },
  ],
  files: [certificate(kind, sender), file("smime.p7s", "")],
  enclosed: [{ headers: [{ name: "from", value: from }], files, enclosed: [] }],
});

const kinds = {
  RC: "RicevutaConsegna",
  MC: "RicevutaImpossibilitaRecapito",
  NS: "RicevutaScarto",
} as const;

/** A receipt of SdI for a file, with the errors that it names. */
const receipt = (
  kind: keyof typeof kinds,
  { hash, name }: { readonly name: string; readonly hash: string },
  ...errors: ReadonlyArray<readonly [code: string, description: string]>
) => {
  const list = Array.map(
    errors,
    ([code, description]) => `<Errore><Codice>${code}</Codice><Descrizione>${description}</Descrizione></Errore>`,
  );
  return file(
    `receipt_${kind}_001.xml`,
    `<?xml version="1.0" encoding="UTF-8"?><?xml-stylesheet type="text/xsl" href="${kind}_v1.1.xsl"?><ns3:${kinds[kind]} xmlns:ns3="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fattura/messaggi/v1.0"><IdentificativoSdI>7${hash.length}</IdentificativoSdI><NomeFile>${name}</NomeFile><Hash>${hash}</Hash>${
      errors.length === 0 ? "" : `<ListaErrori>${Array.join(list, "")}</ListaErrori>`
    }<MessageId>1</MessageId></ns3:${kinds[kind]}>`,
  );
};

/** SdI has seen the name of the file, or the number of the document. */
const repeatedName = ["00002", "Nome file duplicato"] as const;
const repeatedNumber = ["00404", "Fattura duplicata"] as const;
const wrongCode = ["00311", "CodiceDestinatario non valido"] as const;

const start = Effect.fnUntraced(function* (answer?: Parameters<typeof correspond>[0]) {
  yield* TestClock.setTime(DateTime.toEpochMillis(first.now));
  const post = yield* correspond(answer);
  const { opened } = yield* open(sdi, settings, undefined, post.mailbox);
  return { ...post, opened };
});

/** A document as it was written, and with what it was sent. */
const recorded = Effect.fnUntraced(function* (
  opened: InvoiceSystem.InvoiceSystem,
  document: InvoiceSystem.Document = invoice,
  before: Partial<InvoiceSystem.Before> = {},
) {
  const now = yield* DateTime.now;
  const written = yield* Effect.flatMap(opened.write(document, { ...first, now, ...before }), Effect.fromNullishOr);
  const { content, memory } = written;
  const record = { id: clearance, document, content, memory, writtenAt: now };
  return { written, record, file: yield* known(memory) };
});

type Record = Parameters<InvoiceSystem.InvoiceSystem["submit"]>[0][0];

const submitted = Effect.fnUntraced(function* (opened: InvoiceSystem.InvoiceSystem, record: Record) {
  const { outcomes } = yield* opened.submit([record]);
  const [outcome] = outcomes;
  if (outcome?.state !== "sent") return yield* Effect.die("It was not sent.");
  return { ...record, reference: outcome.reference };
});

/** What is said of a document, a while later, so that the mailbox is looked at once more. */
const outcomeOf = Effect.fnUntraced(function* (
  opened: InvoiceSystem.InvoiceSystem,
  sent: InvoiceSystem.Sent,
  after: Duration.Input = "2 minutes",
) {
  yield* TestClock.adjust(after);
  const [outcome] = yield* opened.progress([sent]);
  return outcome;
});

const copy = "Copia della fattura elettronica trasmessa al Sistema di Interscambio.";

layer(database())("Sistema di Interscambio", (it) => {
  it.effect("gets a file by certified mail, under a name that no other one has", () =>
    Effect.gen(function* () {
      const { opened, sent } = yield* start();
      yield* opened.trial;
      const { file: made, record, written } = yield* recorded(opened);
      assert.strictEqual(made.name, "IT01234567890_W0001.xml");
      assert.deepStrictEqual([written.until, written.mark], ["2026-03-16", null]);
      assert.include(written.content, "<ProgressivoInvio>W0001</ProgressivoInvio>");
      yield* submitted(opened, record);
      const [letter] = yield* sent;
      assert.deepStrictEqual(
        [letter?.to, letter?.subject, letter?.file.name],
        ["sdi01@pec.fatturapa.it", made.name, made.name],
      );
      assert.strictEqual(new TextDecoder().decode(letter?.file.content), written.content);
      const next = yield* recorded(opened, creditNote, { last: written.memory });
      assert.strictEqual(next.file.name, "IT01234567890_W0002.xml");
      assert.isNull(next.written.until);
      const far = yield* recorded(opened, invoice, {
        last: { ...made, order: 36, earlier: [], since: "2026-03-04" },
      });
      assert.strictEqual(far.file.name, "IT01234567890_W0011.xml");
    }),
  );

  it.effect("has issued a document once it says so, delivered or not", () =>
    Effect.gen(function* () {
      const { arrive, opened } = yield* start();
      const { file: made, record } = yield* recorded(opened);
      const sent = yield* submitted(opened, record);
      assert.deepStrictEqual(yield* outcomeOf(opened, sent), { state: "sent", reference: sent.reference });
      yield* arrive(delivered([receipt("RC", made)]));
      const mark = {
        code: "",
        above: "",
        below: copy,
        isOnTop: false,
        facts: [{ label: "Identificativo SdI", value: "764" }],
      };
      assert.deepStrictEqual(yield* outcomeOf(opened, sent), { state: "accepted", registered: "764", mark });

      const away = { ...invoice, buyer: person };
      const other = yield* recorded(opened, away, { last: record.memory });
      const waiting = yield* submitted(opened, other.record);
      yield* arrive(delivered([receipt("MC", other.file)]));
      const accepted = yield* outcomeOf(opened, waiting);
      assert.include(accepted?.state === "accepted" ? accepted.mark?.below : "", "area riservata");
      // Nobody abroad has such an area.
      const abroad = { ...waiting, document: { ...away, buyer: american } };
      const outside = yield* outcomeOf(opened, abroad);
      assert.strictEqual(outside?.state === "accepted" ? outside.mark?.below : "", copy);
    }),
  );

  it.effect("refuses in its own words, and gets the next try under another name", () =>
    Effect.gen(function* () {
      const { arrive, opened } = yield* start();
      const { file: made, record } = yield* recorded(opened);
      const sent = yield* submitted(opened, record);
      yield* arrive(delivered([receipt("NS", made, wrongCode, ["00312", "CodiceDestinatario non attivo"])]));
      assert.deepStrictEqual(yield* outcomeOf(opened, sent), {
        state: "refused",
        detail: "00311 CodiceDestinatario non valido; 00312 CodiceDestinatario non attivo",
      });
      const corrected = { ...invoice, buyer: { ...company, receivesAt: "" } };
      const next = yield* recorded(opened, corrected, { last: record.memory, refused: [record.memory] });
      assert.strictEqual(next.file.name, "IT01234567890_W0002.xml");
      const again = yield* submitted(opened, next.record);
      // The refusal of the first file is none of the second one.
      assert.strictEqual((yield* outcomeOf(opened, again))?.state, "sent");
      yield* arrive(delivered([receipt("RC", next.file)]));
      assert.strictEqual((yield* outcomeOf(opened, again))?.state, "accepted");
    }),
  );

  it.effect("takes what was sent twice once, in whatever order it answers", () =>
    Effect.gen(function* () {
      const {
        arrive,
        opened,
        sent: letters,
      } = yield* start((letter) =>
        String.endsWith(`${DateTime.toEpochMillis(first.now)}`)(letter.id)
          ? Failure.unreachable("The connection broke off.")
          : Effect.succeed([]),
      );
      const { file: made, record } = yield* recorded(opened);
      // The mail server has taken it, and nobody knows.
      const { reason } = yield* Effect.flip(opened.submit([record]));
      assert.strictEqual(reason, "Unreachable");
      yield* TestClock.adjust("1 minute");
      const sent = yield* submitted(opened, record);
      const [one, two] = yield* letters;
      assert.deepStrictEqual(one?.file, two?.file);
      assert.notStrictEqual(one?.id, two?.id);
      yield* arrive(delivered([receipt("NS", made, repeatedName)]));
      assert.strictEqual((yield* outcomeOf(opened, sent))?.state, "sent");
      yield* arrive(delivered([receipt("RC", made)]));
      assert.strictEqual((yield* outcomeOf(opened, sent))?.state, "accepted");
      yield* arrive(delivered([receipt("NS", made, repeatedNumber)]));
      assert.strictEqual((yield* outcomeOf(opened, sent))?.state, "accepted");
    }),
  );

  it.effect("tells staff where to look if the receipt of a file that it has had never comes", () =>
    Effect.gen(function* () {
      const { arrive, opened } = yield* start();
      const { file: made, record } = yield* recorded(opened);
      const sent = yield* submitted(opened, record);
      // Nothing for five days: perhaps it has not come there, and the same file finds that out.
      assert.deepStrictEqual(yield* outcomeOf(opened, sent, "6 days"), { state: "waiting" });
      const again = yield* submitted(opened, record);
      yield* arrive(delivered([receipt("NS", made, repeatedName)]));
      assert.strictEqual((yield* outcomeOf(opened, again))?.state, "sent");
      const refused = yield* outcomeOf(opened, again, "6 days");
      assert.include(refused?.state === "refused" ? refused.detail : "", "00002 Nome file duplicato. SdI has had this");

      // Told once more under another name, it says that it has the document.
      const next = yield* recorded(opened, invoice, { last: record.memory, refused: [record.memory] });
      const third = yield* submitted(opened, next.record);
      yield* arrive(delivered([receipt("NS", next.file, repeatedNumber)]));
      assert.strictEqual((yield* outcomeOf(opened, third))?.state, "sent");
      const settled = yield* outcomeOf(opened, third, "6 days");
      assert.deepInclude(settled, { state: "accepted", registered: null });
    }),
  );

  it.effect("still tells of the first file while the second one is asked for", () =>
    Effect.gen(function* () {
      const { arrive, opened } = yield* start();
      const { file: made, record } = yield* recorded(opened);
      const next = yield* recorded(opened, invoice, { last: record.memory, refused: [record.memory] });
      const sent = yield* submitted(opened, next.record);
      yield* arrive(delivered([receipt("NS", next.file, repeatedNumber)]), delivered([receipt("RC", made)]));
      assert.deepInclude(yield* outcomeOf(opened, sent), { state: "accepted", registered: "764" });
    }),
  );

  it.effect("refuses a number that somebody else has used, however often it is tried", () =>
    Effect.gen(function* () {
      const { arrive, opened } = yield* start();
      const { file: made, record } = yield* recorded(opened);
      const sent = yield* submitted(opened, record);
      yield* arrive(delivered([receipt("NS", made, repeatedNumber)]));
      const refused = yield* outcomeOf(opened, sent);
      assert.include(refused?.state === "refused" ? refused.detail : "", "another document with this number");
      const next = yield* recorded(opened, invoice, { last: record.memory, refused: [record.memory] });
      const again = yield* submitted(opened, next.record);
      yield* arrive(delivered([receipt("NS", next.file, repeatedNumber)]));
      assert.strictEqual((yield* outcomeOf(opened, again, "6 days"))?.state, "refused");
    }),
  );

  it.effect("gets a letter once more that certified mail could not deliver, and hears of each letter by itself", () =>
    Effect.gen(function* () {
      const { arrive, opened, sent: letters } = yield* start();
      const { record } = yield* recorded(opened);
      const failed = yield* submitted(opened, record);
      const [letter] = yield* letters;
      const id = Mailbox.messageIdOf({ address: Domain.Email.make(settings.address) }, letter?.id ?? "");
      const notice = (kind: string): Mailbox.Mail => ({
        headers: [
          { name: "x-ricevuta", value: kind },
          { name: "x-riferimento-message-id", value: id },
        ],
        files: [certificate(kind, "esempio@pec.example.it")],
        enclosed: [],
      });
      yield* arrive(notice("accettazione"), notice("preavviso-errore-consegna"));
      assert.strictEqual((yield* outcomeOf(opened, failed))?.state, "sent");
      yield* arrive(notice("errore-consegna"));
      assert.deepStrictEqual(yield* outcomeOf(opened, failed), { state: "waiting" });
      const again = yield* submitted(opened, record);
      assert.strictEqual((yield* outcomeOf(opened, again))?.state, "sent");
    }),
  );

  it.effect("is believed only if it is SdI, and only about our file", () =>
    Effect.gen(function* () {
      const { arrive, opened } = yield* start();
      const { file: made, record } = yield* recorded(opened);
      const sent = yield* submitted(opened, record);
      const good = receipt("RC", made);
      yield* arrive(
        // Another sender, by the word of the providers.
        delivered([good], { from: "sdi27@pec.fatturapa.it", sender: "someone@pec.example.com" }),
        delivered([good], { from: "sdi27@pec.fatturapa.it.example.com" }),
        // A mail that is not certified, which providers wrap as well.
        delivered([good], { kind: "errore" }),
        // The receipt lies beside the original instead of in it, or there is no certificate.
        { ...delivered([]), files: [certificate("posta-certificata", "sdi27@pec.fatturapa.it"), good] },
        { ...delivered([good]), files: [] },
        // Another file, by its name or by its hash.
        delivered([receipt("RC", { ...made, name: "IT01234567890_W0009.xml" })]),
        delivered([receipt("NS", { ...made, hash: "00" }, wrongCode)]),
        // No receipt at all.
        delivered([file(made.name, "<broken"), file("../../etc/passwd", "root"), file("empty.xml", "")]),
      );
      assert.strictEqual((yield* outcomeOf(opened, sent))?.state, "sent");
      yield* arrive(delivered([good]));
      assert.strictEqual((yield* outcomeOf(opened, sent))?.state, "accepted");
    }),
  );

  it.effect("has its mailbox read once for all documents that are asked for together", () =>
    Effect.gen(function* () {
      const { arrive, opened } = yield* start();
      const { file: made, record } = yield* recorded(opened);
      const sent = yield* submitted(opened, record);
      assert.strictEqual((yield* outcomeOf(opened, sent))?.state, "sent");
      yield* arrive(delivered([receipt("RC", made)]));
      assert.strictEqual((yield* outcomeOf(opened, sent, "10 seconds"))?.state, "sent");
      assert.strictEqual((yield* outcomeOf(opened, sent, "1 minute"))?.state, "accepted");
    }),
  );
});

layer(database())("The settings for SdI", (it) => {
  it.effect("take nothing that SdI would not", () =>
    Effect.gen(function* () {
      const wrong = [
        { fiscalCode: "IT01234567890" },
        { rea: "Milano 1234567" },
        { sdiAddress: "sdi01@pec.example.com" },
        { sdiAddress: "sdi01@pecxfatturapa.it" },
        { regime: "RF21" },
      ];
      const read = Schema.decodeUnknownEffect(Schema.toCodecJson(sdi.settings));
      yield* read(settings);
      yield* Effect.forEach(wrong, (change) => Effect.flip(read({ ...settings, ...change })));
    }),
  );
});
