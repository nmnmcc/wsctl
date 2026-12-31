import { assert, expect, layer } from "@effect/vitest";
import { Domain, type InvoiceSystem } from "@nmnmcc/wsctl/plugin";
import { database, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, String } from "effect";

import plugin from "../src/index.ts";
import { type Seller, write } from "../src/Invoice.ts";
import {
  american,
  amount,
  company,
  creditNote,
  debitNote,
  french,
  german,
  invoice,
  line,
  milan,
  person,
  seller,
  untaxed,
  withLines,
} from "./documents.ts";

const fileOf = (told: InvoiceSystem.Document, changes: Partial<Seller> = {}) =>
  write(told, { ...seller, ...changes }, "W0001");

/** Every one of these files was found valid by the schemas 1.2.3 and 1.2.4 of FatturaPA. Here each element has its own line. */
const matches = Effect.fnUntraced(function* (name: string, told: InvoiceSystem.Document, changes?: Partial<Seller>) {
  const file = String.replaceAll("><", ">\n<")(yield* fileOf(told, changes));
  yield* Effect.promise(() => expect(`${file}\n`).toMatchFileSnapshot(`files/${name}.xml`));
  return file;
});

/** The text of the first element with a name. */
const said = (name: string, file: string) => new RegExp(`<${name}>([^<]*)</${name}>`, "u").exec(file)?.[1];
const allOf = (name: string, file: string) =>
  Array.map(
    Array.fromIterable(String.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, "gu"))(file)),
    ([, text = ""]) => text,
  );

const refusalOf = (told: InvoiceSystem.Document, changes?: Partial<Seller>) =>
  Effect.map(Effect.flip(fileOf(told, changes)), ({ detail, reason }) => {
    assert.strictEqual(reason, "Refused");
    return detail;
  });

const dollars = Domain.CurrencyCode.make("USD");

layer(database())("A file of FatturaPA", (it) => {
  it("comes from a plugin that loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("has two rates, and a discount as a line below zero", () =>
    Effect.gen(function* () {
      const told = withLines(
        invoice,
        ...invoice.lines,
        line(-10_00, { description: "Sconto" }),
        line(50_00, { rate: 10_000, description: "Manuale" }),
      );
      const file = yield* matches("company", { ...told, purchaseOrder: "PO-7", paid: amount(20_00) });
      assert.deepStrictEqual(allOf("ImponibileImporto", file), ["90.00", "50.00"]);
      assert.deepStrictEqual(allOf("Imposta", file), ["19.80", "5.00"]);
      assert.strictEqual(said("ImportoTotaleDocumento", file), "164.80");
      assert.strictEqual(said("ImportoPagamento", file), "144.80");
      assert.strictEqual(said("CodiceDestinatario", file), "ABC1234");
      assert.isUndefined(said("Arrotondamento", file));
    }),
  );

  it.effect("goes to a person by their codice fiscale, and to their certified mail if they have one", () =>
    Effect.gen(function* () {
      const file = yield* matches("person", { ...invoice, buyer: person, means: "card" });
      assert.deepStrictEqual(allOf("CodiceFiscale", file), ["01234567890", "VRDDAA80A41F205X"]);
      assert.strictEqual(said("CodiceDestinatario", file), "0000000");
      assert.lengthOf(allOf("IdPaese", file), 2);
      const pec = yield* matches("person-pec", {
        ...invoice,
        buyer: { ...person, receivesAt: " ada@pec.example.it " },
      });
      assert.strictEqual(said("CodiceDestinatario", pec), "0000000");
      assert.strictEqual(said("PECDestinatario", pec), "ada@pec.example.it");
    }),
  );

  it.effect("names the invoice that a note corrects, and has no sign for what is given back", () =>
    Effect.gen(function* () {
      const credit = yield* matches("credit-note", creditNote);
      assert.deepStrictEqual(
        [said("TipoDocumento", credit), said("IdDocumento", credit), said("ImportoTotaleDocumento", credit)],
        ["TD04", "2026-0042", "122.00"],
      );
      assert.isUndefined(said("ImportoPagamento", credit));
      const debit = yield* matches("debit-note", debitNote);
      assert.deepStrictEqual([said("TipoDocumento", debit), said("IdDocumento", debit)], ["TD05", "2026-0042"]);
    }),
  );

  it.effect("says why a line has no tax", () =>
    Effect.gen(function* () {
      const files = {
        union: yield* matches("reverse-charge-union", untaxed("AE", german)),
        italy: yield* matches("reverse-charge-italy", untaxed("AE", company)),
        outside: yield* matches("outside", untaxed("O", american)),
        exempt: yield* fileOf({ ...untaxed("E", company), reason: "Operazione esente per legge" }),
      };
      assert.deepStrictEqual(
        Array.map([files.union, files.italy, files.outside, files.exempt], (file) => [
          allOf("Natura", file),
          said("AliquotaIVA", file),
          said("RiferimentoNormativo", file),
          said("ImportoBollo", file),
        ]),
        [
          [["N2.1", "N2.1"], "0.00", "Inversione contabile", "2.00"],
          [["N6.9", "N6.9"], "0.00", "Inversione contabile", undefined],
          [["N2.1", "N2.1"], "0.00", "Operazione non soggetta", "2.00"],
          [["N4", "N4"], "0.00", "Operazione esente per legge", "2.00"],
        ],
      );
      assert.strictEqual(said("IdCodice", String.slice(String.length(files.union) / 3)(files.union)), "123456789");
      assert.include(files.outside, "600 4th Ave, Floor 2, 98104");
      assert.include(files.outside, "<IdCodice>0000000</IdCodice>");
      assert.deepStrictEqual(allOf("CodiceDestinatario", files.outside), ["XXXXXXX"]);
    }),
  );

  it.effect("has a stamp duty only above 77.47 euros that are not taxed", () =>
    Effect.gen(function* () {
      assert.isUndefined(said("ImportoBollo", yield* fileOf(untaxed("O", american, 77_47))));
      assert.strictEqual(said("ImportoBollo", yield* fileOf(untaxed("O", american, 77_48))), "2.00");
    }),
  );

  it.effect("is one of a sole trader who charges no VAT", () =>
    Effect.gen(function* () {
      const reason = "Operazione effettuata in regime forfettario";
      const file = yield* matches(
        "flat-rate",
        { ...untaxed("E", company), reason },
        { regime: "RF19", fiscalCode: "BNCLRA85T10F205Z", rea: "MI-1234567" },
      );
      assert.strictEqual(said("Natura", file), "N2.2");
      assert.strictEqual(said("RiferimentoNormativo", file), reason);
      assert.strictEqual(said("NumeroREA", file), "1234567");
      const cash = yield* fileOf(invoice, { regime: "RF17" });
      assert.strictEqual(said("EsigibilitaIVA", cash), "D");
    }),
  );

  it.effect("has the VAT of another state beside a line that is declared through the one-stop shop", () =>
    Effect.gen(function* () {
      const told = { ...withLines(invoice, line(100_00, { rate: 20_000 })), buyer: french };
      const file = yield* matches("one-stop-shop", told, { isOneStop: true });
      assert.strictEqual(said("Natura", file), "N7");
      assert.strictEqual(said("RiferimentoTesto", file), "20.00 %, 20.00 EUR");
      assert.strictEqual(said("ImportoTotaleDocumento", file), "120.00");
      assert.isUndefined(said("Arrotondamento", file));
      assert.include(yield* refusalOf(told), "is taxed with 20 %, which is no rate of VAT in Italy. If that VAT");
      // Who stays below the threshold charges the VAT of Italy.
      const small = yield* fileOf({ ...invoice, buyer: french });
      assert.strictEqual(said("AliquotaIVA", small), "22.00");
    }),
  );

  it.effect("is in euros, whatever the document is in", () =>
    Effect.gen(function* () {
      const exchange = { rate: 0.92345, on: Domain.CalendarDate.make("2026-03-03") };
      const told = {
        ...withLines(invoice, line(33_33), line(33_33), line(33_34)),
        currency: { code: dollars, decimals: 2 },
        exchange,
      };
      const file = yield* matches("dollars", told);
      assert.strictEqual(said("Divisa", file), "EUR");
      // Three lines are rounded, and so is the whole.
      assert.deepStrictEqual(allOf("PrezzoTotale", file), ["30.78", "30.78", "30.79"]);
      assert.deepStrictEqual(
        [said("ImponibileImporto", file), said("Imposta", file), said("ImportoTotaleDocumento", file)],
        ["92.35", "20.31", "112.65"],
      );
      assert.strictEqual(said("Arrotondamento", file), "-0.01");
      assert.include(said("Causale", file), "121.99 USD. Cambio del 2026-03-03: 1 USD = 0.92345 EUR.");
      assert.isUndefined(said("ImportoPagamento", file));
    }),
  );

  it.effect("keeps the sum of the document where its taxes were rounded in another way than SdI takes", () =>
    Effect.gen(function* () {
      // Each of twenty lines of 0.02 has a tax of 0.00, and their sum one of 0.09.
      const told = withLines(invoice, ...Array.makeBy(20, () => line(2)));
      const file = yield* matches("small-lines", told);
      assert.deepStrictEqual(
        [said("Imposta", file), said("Arrotondamento", file), said("ImportoTotaleDocumento", file)],
        ["0.09", "-0.09", "0.40"],
      );
    }),
  );

  it.effect("is well-formed whatever somebody has typed, and no longer than each place", () =>
    Effect.gen(function* () {
      const file = yield* matches("odd-signs", {
        ...invoice,
        buyer: { ...company, name: `Łódź\u0000 & <Söhne> “您好” ${String.repeat(90)("x")}` },
        lines: [line(100_00, { description: `Tab\there\u0007, 5 € – ﬁn\n${String.repeat(1200)("è")}` })],
        note: String.repeat(450)("n"),
        reference: "Ärzte 😀",
        purchaseOrder: "Bestellung für den März 2026",
      });
      const names = allOf("Denominazione", file);
      assert.strictEqual(names[1], `Lódz &amp; &lt;Söhne&gt; "??" ${String.repeat(60)("x")}`);
      assert.strictEqual(String.slice(0, 26)(said("Descrizione", file) ?? ""), "Tab here , 5 EUR - fin èèè");
      assert.deepStrictEqual(Array.map(allOf("Causale", file), String.length), [200, 200, 50, 20, 48]);
    }),
  );

  it.effect("says to staff what lacks", () =>
    Effect.gen(function* () {
      const { address } = person;
      const refusals = yield* Effect.forEach(
        [
          { ...invoice, buyer: { ...person, taxId: "" } },
          { ...invoice, buyer: { ...company, taxId: "DE1" } },
          { ...invoice, buyer: { ...person, address: { country: milan.country, area: "MI" } } },
          { ...invoice, buyer: { ...person, address: { ...milan, postcode: "" } } },
          { ...invoice, buyer: { ...person, address, receivesAt: "ABC" } },
          { ...invoice, seller: { ...invoice.seller, taxId: "" } },
          { ...invoice, number: "A very long number 2026" },
          { ...invoice, number: "ABC" },
          untaxed("Z", company),
          withLines(invoice, line(100_00, { rate: 19_000 })),
        ],
        (told) => refusalOf(told),
      );
      const words = [
        "The buyer has no codice fiscale (16 letters and digits)",
        "The buyer has no Partita IVA (IT and 11 digits)",
        "The buyer has to have a name and a whole address",
        "The buyer has to have a name and a whole address",
        "“ABC” is no address for invoices in Italy",
        "The company has to have a name, a Partita IVA",
        "SdI does not take “A very long number 2026” as a number",
        "SdI does not take “ABC” as a number",
        "is taxed with 0 %, which Italy does not have",
        "is taxed with 19 %, which is no rate of VAT in Italy.",
      ];
      Array.forEach(refusals, (refusal, at) => assert.include(refusal, words[at] ?? "nothing"));
    }),
  );
});
