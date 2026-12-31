/**
 * The form FA(3) of the ministry of finance, in which KSeF takes invoices. A note is an invoice of the kind KOR there. Its
 * sums and its lines are what it changes, so those of a credit note are below zero.
 *
 * @see https://github.com/CIRFMF/ksef-api/tree/main/faktury/schemy/FA
 */
import { Domain, Failure, type InvoiceSystem, Money, Xml } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Function, Match, pipe, Schema, String, Struct } from "effect";

import { type Identity, KsefNumber } from "./Numbers.ts";

const { Amount } = Money;
type Document = InvoiceSystem.Document;
type Line = Document["lines"][number];

/** What KSeF takes in no text beside what XML forbids already: control characters and what Unicode keeps for no character. */
const forbidden = /[\p{Cc}\p{Cs}\p{Noncharacter_Code_Point}\s]+/gu;

/** An element with a text of one line, cut to the length that the form allows, or none for an empty one, which it does not take. */
const text = (name: string, value: string, longest = 256) => {
  const line = pipe(
    value,
    String.replace(forbidden, " "),
    String.trim,
    Array.fromIterable,
    Array.take(longest),
    Array.join(""),
    String.trimEnd,
  );
  return line === "" ? [] : [Xml.element(name, line)];
};

/** An element with a text for which the form has a pattern, or none where it does not fit. */
const fitting = (name: string, value: string, pattern: RegExp) =>
  pattern.test(value) ? [Xml.element(name, value)] : [];

/**
 * Where the form wants what was sold under a rate: the name of the rate on a line, the sum without the tax, the tax, and the
 * tax in zloty if the invoice is in another currency. They stand in the order of the form.
 */
const places = {
  usual: { rate: "23", net: "P_13_1", tax: "P_14_1", inZloty: "P_14_1W" },
  reduced: { rate: "8", net: "P_13_2", tax: "P_14_2", inZloty: "P_14_2W" },
  lowest: { rate: "5", net: "P_13_3", tax: "P_14_3", inZloty: "P_14_3W" },
  /** The tax of another member state, which the seller declares in Poland (OSS). */
  elsewhere: { rate: null, net: "P_13_5", tax: "P_14_5", inZloty: null },
  zero: { rate: "0 KR", net: "P_13_6_1", tax: null, inZloty: null },
  exempt: { rate: "zw", net: "P_13_7", tax: null, inZloty: null },
  /** Sold where Poland does not tax. */
  abroad: { rate: "np I", net: "P_13_8", tax: null, inZloty: null },
  /** The same if a company in another member state owes the tax there. */
  toMember: { rate: "np II", net: "P_13_9", tax: null, inZloty: null },
  reversed: { rate: "oo", net: "P_13_10", tax: null, inZloty: null },
} as const;
type Place = keyof typeof places;

/** The rates of Poland for what is not sold by a taxi. */
const rates: Readonly<Record<number, Place>> = { 23_000: "usual", 8_000: "reduced", 5_000: "lowest", 0: "zero" };

/** What decides how the form is filled in, apart from the document. */
export interface Circumstances {
  readonly nip: string;
  readonly identity: Identity;
  /** Whether whoever buys in another member state without a number there pays the tax of that state. */
  readonly isInOss: boolean;
  /** The invoice that a note corrects, if KSeF has it. */
  readonly original: InvoiceSystem.Taken | null;
  readonly now: DateTime.Utc;
}

const placeOf = (
  { category, taxes: [tax, second] }: Line,
  { country }: Document["buyer"]["address"],
  isInOss: boolean,
) => {
  const isElsewhere = country !== "PL" && Array.contains(Domain.memberStates, country);
  return Match.value(category).pipe(
    Match.when("Z", () => Effect.succeed<Place>("zero")),
    Match.when("E", () => Effect.succeed<Place>("exempt")),
    Match.when("O", () => Effect.succeed<Place>("abroad")),
    Match.when("AE", () => Effect.succeed<Place>(country === "PL" ? "reversed" : isElsewhere ? "toMember" : "abroad")),
    Match.when("S", () => {
      if (second !== undefined) return Failure.refused("KSeF takes one tax on each line, and this document has two.");
      const { rate } = tax ?? { rate: 0 };
      const polish = rates[rate];
      if (polish !== undefined && !(isInOss && isElsewhere && rate > 0)) return Effect.succeed(polish);
      return isElsewhere
        ? Effect.succeed<Place>("elsewhere")
        : Failure.refused(
            `KSeF has no place for a tax of ${rate / 1000} % on something sold to ${country}. In Poland, the rates are 23 %, 8 %, 5 % and 0 %.`,
          );
    }),
    Match.exhaustive,
  );
};

const numbered = (identity: Identity, country: Domain.CountryCode) =>
  Match.valueTags(identity, {
    Nip: ({ nip }) => [Xml.element("NIP", nip)],
    Member: ({ digits, prefix }) => [Xml.element("KodUE", prefix), Xml.element("NrVatUE", digits)],
    Elsewhere: ({ number }) => [Xml.element("KodKraju", country), ...text("NrID", number, 50)],
    None: () => [Xml.element("BrakID", "1")],
    Mistyped: () => [Xml.element("BrakID", "1")],
  });

/** An address in the two lines that the form has for one. Of who is known by the country alone there is none. */
const addressed = (address: Document["buyer"]["address"]) => {
  if (address.lines === undefined) return [];
  const { area, country, district, lines, locality, postcode } = address;
  const town = [String.trim(`${postcode} ${locality}`), district, area];
  const [first = [], second = []] = pipe(
    [lines, town],
    Array.map((parts) => Array.join(Array.filter(parts, String.isNonEmpty), ", ")),
    Array.filter(String.isNonEmpty),
    Array.map((line, at) => text(`AdresL${at + 1}`, line, 512)),
  );
  return Array.isReadonlyArrayEmpty(first)
    ? []
    : [Xml.element("Adres", Xml.element("KodKraju", country), ...first, ...second)];
};

/** The law by which something is exempt, as the act of Poland or as the directive of the Union. */
const exemption = (reason: string) => text(/2006\/112/u.test(reason) ? "P_19B" : "P_19A", reason);

/** An answer to one of the questions of the form, which has a one for yes and a two for no. */
const no = (name: string) => Xml.element(name, "2");

const paidBy = {
  transfer: [Xml.element("FormaPlatnosci", "6")],
  card: [Xml.element("FormaPlatnosci", "2")],
  online: [Xml.element("PlatnoscInna", "1"), Xml.element("OpisPlatnosci", "płatność elektroniczna")],
  debit: [Xml.element("PlatnoscInna", "1"), Xml.element("OpisPlatnosci", "polecenie zapłaty")],
};

/** How a document is to be paid, unless it is paid already or pays something back. */
const payment = ({ account, dueOn, kind, means, paid, total }: Document) =>
  kind === "credit_note" || paid >= total
    ? []
    : pipe(
        [
          ...(dueOn === null ? [] : [Xml.element("TerminPlatnosci", Xml.element("Termin", dueOn))]),
          ...(means === null ? [] : paidBy[means]),
          ...(account === null || means !== "transfer" || !/^[\dA-Z]{10,34}$/u.test(account.id)
            ? []
            : [
                Xml.element(
                  "RachunekBankowy",
                  Xml.element("NrRB", account.id),
                  ...fitting("SWIFT", account.bic, /^[A-Z]{6}[A-Z\d]{2}(?:[A-Z\d]{3})?$/u),
                  ...text("OpisRachunku", account.name),
                ),
              ]),
        ],
        (parts) => (Array.isReadonlyArrayEmpty(parts) ? [] : [Xml.element("Platnosc", ...parts)]),
      );

/** The invoice that a note corrects, with its number in KSeF or the sign that it was never there. */
const correction = Effect.fnUntraced(function* (
  { corrects, kind, note }: Document,
  original: InvoiceSystem.Taken | null,
) {
  if (kind === "invoice") return [Xml.element("RodzajFaktury", "VAT")];
  if (corrects === null) return yield* Failure.refused("The note does not say which invoice it corrects.");
  const { registered } = original ?? { registered: null };
  if (original !== null && !Schema.is(KsefNumber)(registered))
    return yield* Failure.refused(
      `The invoice ${corrects.number} is said to be known as ${registered ?? "nothing"}, which is no number of KSeF. A note has to name that number.`,
    );
  return [
    Xml.element("RodzajFaktury", "KOR"),
    ...text("PrzyczynaKorekty", note),
    Xml.element(
      "DaneFaKorygowanej",
      Xml.element("DataWystFaKorygowanej", corrects.issuedOn),
      ...text("NrFaKorygowanej", corrects.number),
      ...(registered === null
        ? [Xml.element("NrKSeFN", "1")]
        : [Xml.element("NrKSeF", "1"), Xml.element("NrKSeFFaKorygowanej", registered)]),
    ),
  ];
});

/** Fills in the form for a document. */
export const fill = Effect.fnUntraced(function* (
  document: Document,
  { identity, isInOss, nip, now, original }: Circumstances,
) {
  const { buyer, currency, kind, lines, note, number, paid, reason, seller, total } = document;
  if (currency.decimals > 2)
    return yield* Failure.refused(
      `KSeF takes amounts with two decimals, and those in ${currency.code} have ${currency.decimals}.`,
    );
  const signed = kind === "credit_note" ? Amount.negate : Function.identity<Money.Amount.Amount>;
  const decimal = (amount: Money.Amount.Amount) => Amount.format(amount, currency.decimals);

  // A note is converted with the rate of its invoice, as it changes what was declared with that. The form takes six
  // decimals of a rate, and the tax is converted with what stands there.
  const { rate } = (original?.document ?? document).exchange;
  const exchange = Amount.Amount.make(Math.round(rate * 1_000_000));
  const isForeign = currency.code !== "PLN";
  const inZloty = (tax: Money.Amount.Amount) =>
    Amount.format(Amount.quotient(BigInt(tax) * BigInt(exchange), 10n ** BigInt(4 + currency.decimals)), 2);

  const placed = yield* Effect.forEach(lines, (line) =>
    Effect.map(placeOf(line, buyer.address, isInOss), (place) => ({
      ...line,
      place,
      price: line.net,
      net: signed(line.net),
      tax: signed(Amount.sumAll(Array.map(line.taxes, Struct.get("amount")))),
    })),
  );
  const isPlaced = (...some: ReadonlyArray<Place>) => Array.some(placed, ({ place }) => Array.contains(some, place));

  const sums = Array.flatMap(Struct.keys(places), (name) => {
    const there = Array.filter(placed, ({ place }) => place === name);
    if (Array.isReadonlyArrayEmpty(there)) return [];
    const place = places[name];
    const tax = Amount.sumAll(Array.map(there, Struct.get("tax")));
    return [
      Xml.element(place.net, decimal(Amount.sumAll(Array.map(there, Struct.get("net"))))),
      ...(place.tax === null ? [] : [Xml.element(place.tax, decimal(tax))]),
      ...(place.inZloty === null || !isForeign ? [] : [Xml.element(place.inZloty, inZloty(tax))]),
    ];
  });

  // What everything on it was sold for is said once, and else beside each line on which day its time ends.
  const first = placed[0]?.period ?? null;
  const common =
    first !== null &&
    Array.every(placed, ({ period }) => period !== null && period.start === first.start && period.end === first.end)
      ? first
      : null;

  const rows = Array.map(placed, (line, at) => {
    const place = places[line.place];
    const isClassified = /^\d\d\.\d\d(?:\.\d{1,2}(?:\.\d)?)?$/u.test(line.code);
    return Xml.element(
      "FaWiersz",
      Xml.element("NrWierszaFa", `${at + 1}`),
      ...(common !== null || line.period === null ? [] : [Xml.element("P_6A", line.period.end)]),
      ...text("P_7", line.description, 512),
      ...text(isClassified ? "PKWiU" : "Indeks", line.code, 50),
      Xml.element("P_8A", "usł."),
      Xml.element("P_8B", kind === "credit_note" ? "-1" : "1"),
      Xml.element("P_9A", decimal(line.price)),
      Xml.element("P_11", decimal(line.net)),
      ...(place.rate === null
        ? [Xml.element("P_12_XII", `${(line.taxes[0]?.rate ?? 0) / 1000}`), Xml.element("Procedura", "WSTO_EE")]
        : [Xml.element("P_12", place.rate)]),
      ...(place.inZloty === null || !isForeign ? [] : [Xml.element("KursWaluty", Amount.format(exchange, 6))]),
    );
  });

  if (isPlaced("exempt") && Array.isReadonlyArrayEmpty(exemption(reason)))
    return yield* Failure.refused(
      "KSeF wants to know by which law something is exempt from the tax. Enter it as the reason for no tax in the settings of e-invoices, take this invoice back with a credit note, and issue another one.",
    );
  const isReversed = Array.some(lines, ({ category }) => category === "AE");
  const footer = [seller.registration, ...(kind === "invoice" ? [note] : [])];

  const { address } = seller;
  const form = {
    name: "Faktura",
    attributes: { xmlns: "http://crd.gov.pl/wzor/2025/06/25/13775/" },
    children: [
      Xml.element(
        "Naglowek",
        {
          name: "KodFormularza",
          attributes: { kodSystemowy: "FA (3)", wersjaSchemy: "1-0E" },
          children: ["FA"],
        },
        Xml.element("WariantFormularza", "3"),
        Xml.element("DataWytworzeniaFa", DateTime.formatIso(now)),
        Xml.element("SystemInfo", "wsctl"),
      ),
      Xml.element(
        "Podmiot1",
        ...(isPlaced("toMember") ? [Xml.element("PrefiksPodatnika", "PL")] : []),
        Xml.element("DaneIdentyfikacyjne", Xml.element("NIP", nip), ...text("Nazwa", seller.name, 512)),
        ...addressed(address),
        ...pipe(
          [
            ...fitting("Email", seller.email, /^[^\s@]+@[^\s@]{1,190}$/u),
            ...fitting("Telefon", seller.phone, /^\S{1,16}$/u),
          ],
          (contacts) => (Array.isReadonlyArrayEmpty(contacts) ? [] : [Xml.element("DaneKontaktowe", ...contacts)]),
        ),
      ),
      Xml.element(
        "Podmiot2",
        Xml.element(
          "DaneIdentyfikacyjne",
          ...numbered(identity, buyer.address.country),
          ...text("Nazwa", buyer.name, 512),
        ),
        ...addressed(buyer.address),
        // Neither a part of a municipality nor a member of a group: nobody has asked the customer.
        no("JST"),
        no("GV"),
      ),
      Xml.element(
        "Fa",
        Xml.element("KodWaluty", currency.code),
        Xml.element("P_1", document.issuedOn),
        ...text("P_2", number),
        ...(common === null
          ? []
          : [Xml.element("OkresFa", Xml.element("P_6_Od", common.start), Xml.element("P_6_Do", common.end))]),
        ...sums,
        Xml.element("P_15", decimal(signed(total))),
        Xml.element(
          "Adnotacje",
          no("P_16"),
          no("P_17"),
          Xml.element("P_18", isReversed ? "1" : "2"),
          no("P_18A"),
          Xml.element(
            "Zwolnienie",
            ...(isPlaced("exempt") ? [Xml.element("P_19", "1"), ...exemption(reason)] : [Xml.element("P_19N", "1")]),
          ),
          Xml.element("NoweSrodkiTransportu", Xml.element("P_22N", "1")),
          no("P_23"),
          Xml.element("PMarzy", Xml.element("P_PMarzyN", "1")),
        ),
        ...(yield* correction(document, original)),
        ...Array.map(text("Wartosc", document.reference), (value) =>
          Xml.element("DodatkowyOpis", Xml.element("Klucz", "Numer referencyjny nabywcy"), value),
        ),
        ...rows,
        ...(kind === "credit_note" || paid <= 0
          ? []
          : [
              Xml.element(
                "Rozliczenie",
                Xml.element(
                  "Odliczenia",
                  Xml.element("Kwota", decimal(paid)),
                  Xml.element("Powod", "zapłacono przed wystawieniem faktury"),
                ),
                Xml.element("SumaOdliczen", decimal(paid)),
                Xml.element("DoZaplaty", decimal(Amount.subtract(total, paid))),
              ),
            ]),
        ...payment(document),
        ...Array.map(text("NrZamowienia", document.purchaseOrder), (order) =>
          Xml.element("WarunkiTransakcji", Xml.element("Zamowienia", order)),
        ),
      ),
      ...pipe(
        Array.flatMap(footer, (line) => text("StopkaFaktury", line, 3500)),
        (lasts) =>
          Array.isReadonlyArrayEmpty(lasts)
            ? []
            : [Xml.element("Stopka", ...Array.map(lasts, (last) => Xml.element("Informacje", last)))],
      ),
    ],
  };
  // Every sign that XML does not take was taken out of the texts.
  return yield* Effect.orDie(Xml.write(form));
});
