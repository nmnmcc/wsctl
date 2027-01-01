/**
 * The fields of the files for DATEV, as the samples that it publishes name them in the line below the header: the title of
 * each, in quotes if it is for a text.
 */
import { Array } from "effect";

/** What is in each row of a batch of postings. */
export const batchFields =
  'Umsatz (ohne Soll/Haben-Kz);"Soll/Haben-Kennzeichen";"WKZ Umsatz";Kurs;Basis-Umsatz;"WKZ Basis-Umsatz";' +
  'Konto;Gegenkonto (ohne BU-Schlüssel);"BU-Schlüssel";Belegdatum;"Belegfeld 1";"Belegfeld 2";Skonto;' +
  '"Buchungstext";Postensperre;"Diverse Adressnummer";Geschäftspartnerbank;Sachverhalt;"Zinssperre";' +
  '"Beleglink";"Beleginfo - Art 1";"Beleginfo - Inhalt 1";"Beleginfo - Art 2";"Beleginfo - Inhalt 2";' +
  '"Beleginfo - Art 3";"Beleginfo - Inhalt 3";"Beleginfo - Art 4";"Beleginfo - Inhalt 4";' +
  '"Beleginfo - Art 5";"Beleginfo - Inhalt 5";"Beleginfo - Art 6";"Beleginfo - Inhalt 6";' +
  '"Beleginfo - Art 7";"Beleginfo - Inhalt 7";"Beleginfo - Art 8";"Beleginfo - Inhalt 8";' +
  '"KOST1 - Kostenstelle";"KOST2 - Kostenstelle";Kost-Menge;"EU-Land u. UStID (Bestimmung)";' +
  'EU-Steuersatz (Bestimmung);"Abw. Versteuerungsart";Sachverhalt L+L;"Funktionsergänzung L+L";' +
  'BU 49 Hauptfunktionstyp;BU 49 Hauptfunktionsnummer;BU 49 Funktionsergänzung;"Zusatzinformation - Art 1";' +
  '"Zusatzinformation- Inhalt 1";"Zusatzinformation - Art 2";"Zusatzinformation- Inhalt 2";' +
  '"Zusatzinformation - Art 3";"Zusatzinformation- Inhalt 3";"Zusatzinformation - Art 4";' +
  '"Zusatzinformation- Inhalt 4";"Zusatzinformation - Art 5";"Zusatzinformation- Inhalt 5";' +
  '"Zusatzinformation - Art 6";"Zusatzinformation- Inhalt 6";"Zusatzinformation - Art 7";' +
  '"Zusatzinformation- Inhalt 7";"Zusatzinformation - Art 8";"Zusatzinformation- Inhalt 8";' +
  '"Zusatzinformation - Art 9";"Zusatzinformation- Inhalt 9";"Zusatzinformation - Art 10";' +
  '"Zusatzinformation- Inhalt 10";"Zusatzinformation - Art 11";"Zusatzinformation- Inhalt 11";' +
  '"Zusatzinformation - Art 12";"Zusatzinformation- Inhalt 12";"Zusatzinformation - Art 13";' +
  '"Zusatzinformation- Inhalt 13";"Zusatzinformation - Art 14";"Zusatzinformation- Inhalt 14";' +
  '"Zusatzinformation - Art 15";"Zusatzinformation- Inhalt 15";"Zusatzinformation - Art 16";' +
  '"Zusatzinformation- Inhalt 16";"Zusatzinformation - Art 17";"Zusatzinformation- Inhalt 17";' +
  '"Zusatzinformation - Art 18";"Zusatzinformation- Inhalt 18";"Zusatzinformation - Art 19";' +
  '"Zusatzinformation- Inhalt 19";"Zusatzinformation - Art 20";"Zusatzinformation- Inhalt 20";"Stück";' +
  '"Gewicht";Zahlweise;Forderungsart;Veranlagungsjahr;"Zugeordnete Fälligkeit";Skontotyp;Auftragsnummer;' +
  'Buchungstyp;"USt-Schlüssel (Anzahlungen)";"EU-Land (Anzahlungen)";Sachverhalt L+L (Anzahlungen);' +
  '"EU-Steuersatz (Anzahlungen)";Erlöskonto (Anzahlungen);Herkunft-Kz;Buchungs GUID;"KOST-Datum";' +
  '"SEPA-Mandatsreferenz";Skontosperre;"Gesellschaftername";Beteiligtennummer;"Identifikationsnummer";' +
  '"Zeichnernummer";Postensperre bis;"Bezeichnung SoBil-Sachverhalt";Kennzeichen SoBil-Buchung;' +
  'Festschreibung;Leistungsdatum;Datum Zuord. Steuerperiode;Fälligkeit;"Generalumkehr (GU)";Steuersatz;' +
  '"Land";"Abrechnungsreferenz";BVV-Position;"EU-Land u. UStID (Ursprung)";EU-Steuersatz (Ursprung);' +
  "Abw. Skontokonto";

/** An account at a bank, of which a debtor can have ten. */
const bankFields = (bank: number) =>
  `"Bankleitzahl ${bank}";"Bankbezeichnung ${bank}";"Bank-Kontonummer ${bank}";"Länderkennzeichen ${bank}";` +
  `"IBAN-Nr. ${bank}";"Leerfeld";"SWIFT-Code ${bank}";"Abw. Kontoinhaber ${bank}";"Kennz. Hauptbankverb. ${bank}";` +
  `Bankverb ${bank} Gültig von;Bankverb ${bank} Gültig bis`;

/** What is in each row of a file of debtors. */
export const debtorFields = Array.join(
  [
    'Konto;"Name (Adressattyp Unternehmen)";"Unternehmensgegenstand";"Name (Adressattyp natürl. Person)";' +
      '"Vorname (Adressattyp natürl. Person)";"Name (Adressattyp keine Angabe)";"Adressattyp";' +
      '"Kurzbezeichnung";"EU-Land";"EU-UStID";"Anrede";"Titel/Akad. Grad";"Adelstitel";"Namensvorsatz";' +
      '"Adressart";"Straße";"Postfach";"Postleitzahl";"Ort";"Land";"Versandzusatz";"Adresszusatz";' +
      '"Abweichende Anrede";"Abw. Zustellbezeichnung 1";"Abw. Zustellbezeichnung 2";' +
      'Kennz. Korrespondenzadresse;Adresse Gültig von;Adresse Gültig bis;"Telefon";"Bemerkung (Telefon)";' +
      '"Telefon GL";"Bemerkung (Telefon GL)";"E-Mail";"Bemerkung (E-Mail)";"Internet";"Bemerkung (Internet)";' +
      '"Fax";"Bemerkung (Fax)";"Sonstige";"Bemerkung (Sonstige)"',
    ...Array.map(Array.range(1, 5), bankFields),
    '"Leerfeld";"Briefanrede";"Grußformel";"Kunden-/Lief.-Nr.";"Steuernummer";"Sprache";"Ansprechpartner";' +
      '"Vertreter";"Sachbearbeiter";Diverse-Konto;Ausgabeziel;"Währungssteuerung";Kreditlimit (Debitor);' +
      "Zahlungsbedingung;Fälligkeit in Tagen (Debitor);Skonto in Prozent (Debitor);Kreditoren-Ziel 1 Tg.;" +
      "Kreditoren-Skonto 1 %;Kreditoren-Ziel 2 Tg.;Kreditoren-Skonto 2 %;Kreditoren-Ziel 3 Brutto Tg.;" +
      "Kreditoren-Ziel 4 Tg.;Kreditoren-Skonto 4 %;Kreditoren-Ziel 5 Tg.;Kreditoren-Skonto 5 %;Mahnung;" +
      "Kontoauszug;Mahntext 1;Mahntext 2;Mahntext 3;Kontoauszugstext;Mahnlimit Betrag;Mahnlimit %;" +
      'Zinsberechnung;Mahnzinssatz 1;Mahnzinssatz 2;Mahnzinssatz 3;"Lastschrift";"Leerfeld";Mandantenbank;' +
      '"Zahlungsträger";"Indiv. Feld 1";"Indiv. Feld 2";"Indiv. Feld 3";"Indiv. Feld 4";"Indiv. Feld 5";' +
      '"Indiv. Feld 6";"Indiv. Feld 7";"Indiv. Feld 8";"Indiv. Feld 9";"Indiv. Feld 10";"Indiv. Feld 11";' +
      '"Indiv. Feld 12";"Indiv. Feld 13";"Indiv. Feld 14";"Indiv. Feld 15";' +
      '"Abweichende Anrede (Rechnungsadresse)";"Adressart (Rechnungsadresse)";"Straße (Rechnungsadresse)";' +
      '"Postfach (Rechnungsadresse)";"Postleitzahl (Rechnungsadresse)";"Ort (Rechnungsadresse)";' +
      '"Land (Rechnungsadresse)";"Versandzusatz (Rechnungsadresse)";"Adresszusatz (Rechnungsadresse)";' +
      '"Abw. Zustellbezeichnung 1 (Rechnungsadresse)";"Abw. Zustellbezeichnung 2 (Rechnungsadresse)";' +
      "Adresse Gültig von (Rechnungsadresse);Adresse Gültig bis (Rechnungsadresse)",
    ...Array.map(Array.range(6, 10), bankFields),
    '"Nummer Fremdsystem";Insolvent;"SEPA-Mandatsreferenz 1";"SEPA-Mandatsreferenz 2";' +
      '"SEPA-Mandatsreferenz 3";"SEPA-Mandatsreferenz 4";"SEPA-Mandatsreferenz 5";"SEPA-Mandatsreferenz 6";' +
      '"SEPA-Mandatsreferenz 7";"SEPA-Mandatsreferenz 8";"SEPA-Mandatsreferenz 9";"SEPA-Mandatsreferenz 10";' +
      "Verknüpftes OPOS-Konto;Mahnsperre bis;Lastschriftsperre bis;Zahlungssperre bis;Gebührenberechnung;" +
      "Mahngebühr 1;Mahngebühr 2;Mahngebühr 3;Pauschalenberechnung;Verzugspauschale 1;Verzugspauschale 2;" +
      'Verzugspauschale 3;"Alternativer Suchname";Status;Anschrift manuell geändert (Korrespondenzadresse);' +
      '"Anschrift individuell (Korrespondenzadresse)";Anschrift manuell geändert (Rechnungsadresse);' +
      '"Anschrift individuell (Rechnungsadresse)";Fristberechnung bei Debitor;Mahnfrist 1;Mahnfrist 2;' +
      "Mahnfrist 3;Letzte Frist",
  ],
  ";",
);
