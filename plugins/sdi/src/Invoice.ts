/**
 * A document as a file of FatturaPA for private customers (FPR12). What is written is valid by the schemas 1.2.3 and
 * 1.2.4, which differ in nothing else than one more scheme of taxes.
 */
import { Domain, Failure, type InvoiceSystem, Money, Xml } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, pipe, String } from "effect";

import * as Taxes from "./Taxes.ts";
import { pieces, within } from "./Writing.ts";

const { Amount } = Money;

type Element = ReturnType<typeof Xml.element>;
type Address = Domain.Address;

/** What the seller says of itself beside what stands on the document. */
export interface Seller extends Taxes.Terms {
  /** The codice fiscale, by which SdI knows who sends. */
  readonly fiscalCode: string;
  /** The office and the number in the register of companies, such as `MI-1234567`, or empty. */
  readonly rea: string;
}

/** An element of what there is of its parts. */
const of = (name: string, ...parts: ReadonlyArray<Element | ReadonlyArray<Element> | null>): Element =>
  Xml.element(name, ...Array.flatMap(parts, (part) => (part === null ? [] : "name" in part ? [part] : part)));

/** An element with a text, unless it is empty. */
const say = (name: string, text: string | null): Element | null =>
  text === null || text === "" ? null : Xml.element(name, text);

const amount = (name: string, value: Money.Amount.Amount) => Xml.element(name, Amount.format(value, 2));

/** What people can do about a document on which something is missing or wrong, as it does not change any more. */
const remedy = "Correct it at the customer, take this document back with a credit note, and issue another one.";

const lacking = (what: string) => Failure.refused(`${what} ${remedy}`);

const shorter = (text: string) => pipe(text, String.toUpperCase, String.replace(/[^A-Z0-9]/gu, ""));

/** The number of a company in Italy, with or without the prefix of its country. */
const company = /^(?:IT)?(\d{11})$/u;

/** How somebody is known to the tax office. */
interface Identity {
  /** Whether it is one of Italy, so that SdI has an address of theirs. */
  readonly isKnownHere: boolean;
  readonly elements: ReadonlyArray<Element>;
}

const vatNumber = (country: string, code: string): Element =>
  Xml.element("IdFiscaleIVA", Xml.element("IdPaese", country), Xml.element("IdCodice", code));

const identified = ({ address: { country }, isCompany, taxId }: InvoiceSystem.Document["buyer"]) => {
  const id = shorter(taxId);
  const number = company.exec(id)?.[1];
  const known = (...elements: ReadonlyArray<Element>) =>
    Effect.succeed({ isKnownHere: true, elements } satisfies Identity);
  if (country === Taxes.italy) {
    // An association has a codice fiscale that looks like the number of a company.
    if (number !== undefined) return known(isCompany ? vatNumber("IT", number) : Xml.element("CodiceFiscale", number));
    if (/^[A-Z0-9]{16}$/u.test(id)) return known(Xml.element("CodiceFiscale", id));
    return lacking(
      isCompany
        ? "The buyer has no Partita IVA (IT and 11 digits) and no codice fiscale as tax ID, without which SdI takes no invoice."
        : "The buyer has no codice fiscale (16 letters and digits) as tax ID, without which SdI takes no invoice.",
    );
  }
  if (number !== undefined && String.startsWith("IT")(id)) return known(vatNumber("IT", number));
  // The number stands without the letters of its state, which are not those of the country in Greece.
  const prefix = country === "GR" ? "EL" : country;
  const code = Array.contains(Domain.memberStates, country)
    ? String.replace(new RegExp(`^${prefix}`, "u"), "")(id)
    : id;
  return Effect.succeed({
    isKnownHere: false,
    // Somebody without a number is told of all the same.
    elements: [
      vatNumber(
        country,
        pipe(code, String.slice(0, 28), (cut) => (cut === "" ? "0000000" : cut)),
      ),
    ],
  } satisfies Identity);
};

/** Where the buyer receives, by the code of a channel, by certified mail, or nowhere. */
const receiving = ({ receivesAt }: InvoiceSystem.Document["buyer"], { isKnownHere }: Identity) => {
  const at = String.trim(receivesAt);
  const code = String.toUpperCase(at);
  if (!isKnownHere) return Effect.succeed({ code: "XXXXXXX", mail: null });
  if (at === "") return Effect.succeed({ code: "0000000", mail: null });
  if (/^[A-Z0-9]{7}$/u.test(code)) return Effect.succeed({ code, mail: null });
  if (/^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/u.test(at) && at.length <= 256)
    return Effect.succeed({ code: "0000000", mail: at });
  return Failure.refused(
    `“${at}” is no address for invoices in Italy. That is a Codice Destinatario of 7 letters and digits, or an address of certified mail (PEC). Correct it at the customer and have the invoice told once more.`,
  );
};

/** An address. A country abroad has postcodes of another kind, which stand beside the street. */
const seat = (address: Address) => {
  const isHere = address.country === Taxes.italy;
  const place = within(60)(address.locality || address.district || address.area || (isHere ? "" : address.country));
  const street = within(60)(Array.join(address.lines, ", "));
  if (isHere && (!/^\d{5}$/u.test(address.postcode) || place === "" || street === "")) return Option.none();
  const postcode = within(20)(address.postcode);
  return Option.some(
    of(
      "Sede",
      say(
        "Indirizzo",
        isHere || postcode === "" ? street || "-" : `${within(58 - postcode.length)(street) || "-"}, ${postcode}`,
      ),
      say("CAP", isHere ? address.postcode : "00000"),
      say("Comune", place),
      say("Provincia", isHere && /^[A-Z]{2}$/u.test(address.area) ? address.area : null),
      say("Nazione", address.country),
    ),
  );
};

/** A name. First and last name are not known apart, so a person has it as a company does. */
const named = (name: string) =>
  pipe(within(80)(name), (text) =>
    text === "" ? Option.none() : Option.some(of("Anagrafica", say("Denominazione", text))),
  );

const from = Effect.fnUntraced(function* ({ seller }: InvoiceSystem.Document, { fiscalCode, rea, regime }: Seller) {
  const number = company.exec(shorter(seller.taxId))?.[1];
  const [office, registered] = String.split(rea, "-");
  const place = seat(seller.address);
  const name = named(seller.name);
  if (number === undefined || Option.isNone(place) || Option.isNone(name)) {
    return yield* Failure.refused(
      "The company has to have a name, a Partita IVA (IT and 11 digits) as VAT ID and an address in Italy with a postcode of 5 digits. Correct it in the settings and issue a new invoice.",
    );
  }
  return of(
    "CedentePrestatore",
    of(
      "DatiAnagrafici",
      vatNumber("IT", number),
      say("CodiceFiscale", fiscalCode),
      name.value,
      say("RegimeFiscale", regime),
    ),
    place.value,
    registered === undefined
      ? null
      : of("IscrizioneREA", say("Ufficio", office), say("NumeroREA", registered), say("StatoLiquidazione", "LN")),
  );
});

const to = Effect.fnUntraced(function* ({ buyer }: InvoiceSystem.Document, { elements }: Identity) {
  const { address } = buyer;
  const place = address.lines === undefined ? Option.none() : seat(address);
  const name = named(buyer.name);
  if (Option.isNone(name) || Option.isNone(place)) {
    return yield* lacking(
      "The buyer has to have a name and a whole address, in Italy with a postcode of 5 digits, without which SdI takes no invoice.",
    );
  }
  return of("CessionarioCommittente", of("DatiAnagrafici", elements, name.value), place.value);
});

/** What SdI calls the kinds of documents. */
const kinds = { invoice: "TD01", credit_note: "TD04", debit_note: "TD05" } as const;

/** What has a place of its own only if it is short and in plain letters. */
const isPlain = (text: string): boolean => /^[\x20-\x7E]{1,20}$/u.test(text);

/** What stands on the document and has no other place. */
const remarks = ({ currency, exchange, note, purchaseOrder, reference, total }: InvoiceSystem.Document) =>
  Array.flatMap(
    [
      note,
      reference === "" ? "" : `Riferimento: ${reference}`,
      purchaseOrder === "" || isPlain(purchaseOrder) ? "" : `Ordine di acquisto: ${purchaseOrder}`,
      currency.code === "EUR"
        ? ""
        : `Importo totale del documento: ${Amount.format(total, currency.decimals)} ${currency.code}. Cambio del ${exchange.on}: 1 ${currency.code} = ${exchange.rate} EUR.`,
    ],
    pieces(200),
  );

const general = (
  document: InvoiceSystem.Document,
  { isStamped, rounding }: { readonly isStamped: boolean; readonly rounding: Money.Amount.Amount },
) => {
  const { corrects, issuedOn, kind, number, purchaseOrder, total } = document;
  return of(
    "DatiGenerali",
    of(
      "DatiGeneraliDocumento",
      say("TipoDocumento", kinds[kind]),
      say("Divisa", "EUR"),
      say("Data", issuedOn),
      say("Numero", number),
      isStamped ? of("DatiBollo", say("BolloVirtuale", "SI"), say("ImportoBollo", "2.00")) : null,
      amount("ImportoTotaleDocumento", Taxes.euros(document)(total)),
      rounding === 0 ? null : amount("Arrotondamento", rounding),
      Array.map(remarks(document), (remark) => Xml.element("Causale", remark)),
    ),
    isPlain(purchaseOrder) ? of("DatiOrdineAcquisto", say("IdDocumento", purchaseOrder)) : null,
    corrects === null
      ? null
      : of("DatiFattureCollegate", say("IdDocumento", corrects.number), say("Data", corrects.issuedOn)),
  );
};

const detail = (document: InvoiceSystem.Document) => (taxed: Taxes.Taxed, index: number) => {
  const { line, net, taxation } = taxed;
  return of(
    "DettaglioLinee",
    say("NumeroLinea", `${index + 1}`),
    say("Descrizione", within(1000)(line.description) || "-"),
    say("DataInizioPeriodo", line.period?.start ?? null),
    say("DataFinePeriodo", line.period?.end ?? null),
    amount("PrezzoUnitario", net),
    amount("PrezzoTotale", net),
    say("AliquotaIVA", Taxes.percent(taxation.rate)),
    say("Natura", taxation.nature?.code ?? null),
    Taxes.isForeign(taxation)
      ? of("AltriDatiGestionali", say("TipoDato", "OSS"), say("RiferimentoTesto", Taxes.foreignTaxOf(document, taxed)))
      : null,
  );
};

const summary =
  (regime: Seller["regime"]) =>
  ({ nature, rate, tax, taxable }: Taxes.Sum) =>
    of(
      "DatiRiepilogo",
      say("AliquotaIVA", Taxes.percent(rate)),
      say("Natura", nature?.code ?? null),
      amount("ImponibileImporto", taxable),
      amount("Imposta", tax),
      // In the scheme of cash VAT it is owed once the invoice is paid.
      nature === null ? say("EsigibilitaIVA", regime === "RF17" ? "D" : "I") : null,
      say("RiferimentoNormativo", nature === null ? null : within(100)(nature.norm)),
    );

/** The ways to pay that have a code. What goes through an online service can be any of them. */
const ways: Partial<Record<NonNullable<InvoiceSystem.Document["means"]>, string>> = {
  transfer: "MP05",
  card: "MP08",
  debit: "MP19",
};

/** What is still to be paid, and how. In another currency it is not known what will be paid in euros. */
const payment = (document: InvoiceSystem.Document) => {
  const { account, currency, dueOn, kind, means, paid, total } = document;
  const way = means === null ? undefined : ways[means];
  const left = Amount.subtract(total, paid);
  if (way === undefined || left <= 0 || currency.code !== "EUR" || kind === "credit_note") return null;
  const isIban = way === "MP05" && account !== null && /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/iu.test(account.id);
  return of(
    "DatiPagamento",
    say("CondizioniPagamento", "TP02"),
    of(
      "DettaglioPagamento",
      say("ModalitaPagamento", way),
      say("DataScadenzaPagamento", dueOn),
      amount("ImportoPagamento", Taxes.euros(document)(left)),
      isIban ? say("IBAN", account.id) : null,
      isIban && /^[A-Z]{6}[A-Z2-9][A-NP-Z0-9](?:[A-Z0-9]{3})?$/u.test(account.bic) ? say("BIC", account.bic) : null,
    ),
  );
};

/** The file of a document. `sign` tells it from every other one that the seller sends. */
export const write = Effect.fnUntraced(function* (document: InvoiceSystem.Document, seller: Seller, sign: string) {
  const { buyer, number, total } = document;
  if (!isPlain(number) || !/\d/u.test(number)) {
    return yield* Failure.refused(
      `SdI does not take “${number}” as a number. It takes at most 20 plain letters, digits and signs with one digit among them. Shorten the numbers in the settings and issue a new document.`,
    );
  }
  const identity = yield* identified(buyer);
  const { code, mail } = yield* receiving(buyer, identity);
  const lines = yield* Taxes.taxed(document, seller);
  const sums = Taxes.summedUp(document, lines);
  const foreign = Taxes.chargedBy(
    document,
    Array.filter(lines, ({ taxation }) => Taxes.isForeign(taxation)),
  );
  const summed = Amount.sumAll([foreign, ...Array.flatMap(sums, ({ tax, taxable }) => [taxable, tax])]);
  const root = of(
    "p:FatturaElettronica",
    of(
      "FatturaElettronicaHeader",
      of(
        "DatiTrasmissione",
        of("IdTrasmittente", say("IdPaese", "IT"), say("IdCodice", seller.fiscalCode)),
        say("ProgressivoInvio", sign),
        say("FormatoTrasmissione", "FPR12"),
        say("CodiceDestinatario", code),
        say("PECDestinatario", mail),
      ),
      yield* from(document, seller),
      yield* to(document, identity),
    ),
    of(
      "FatturaElettronicaBody",
      general(document, {
        isStamped: Taxes.isStamped(sums),
        rounding: Amount.subtract(Taxes.euros(document)(total), summed),
      }),
      of("DatiBeniServizi", Array.map(lines, detail(document)), Array.map(sums, summary(seller.regime))),
      payment(document),
    ),
  );
  // Nothing is left in it that XML does not take.
  return yield* Effect.orDie(
    Xml.write({
      ...root,
      attributes: {
        versione: "FPR12",
        "xmlns:p": "http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2",
      },
    }),
  );
});
