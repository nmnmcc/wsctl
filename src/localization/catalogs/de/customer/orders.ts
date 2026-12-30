import { pluralOf } from "../../../Plural.ts";
import type { CustomerTexts } from "../../en/customer/index.ts";

const plural = pluralOf("de");

export const orders: CustomerTexts["orders"] = {
  order: "Nummer",
  all: "Alle",
  part: "Status",
  parts: { open: "In Bearbeitung", done: "Abgeschlossen", withdrawn: "Storniert" },
  search: "Nummer, Inhalt",
  contents: "Inhalt",
  product: "Produkt",
  placed: "Bestellt",
  /** Said on the day of the order. */
  received: "Bestellung eingegangen",
  /** What the money of a transfer is waited for. */
  afterTransfer: (amount: string): string => `Ausführung nach Eingang von ${amount}`,
  cycle: "Laufzeit",
  invoice: "Rechnung",
  empty: "Keine Bestellungen",
  title: (number: string) => `Bestellung ${number}`,
  onceArrived: "Einrichtung nach Zahlungseingang",
  onceWaited: (days) =>
    plural(days, {
      one: `Einrichtung, sobald seit dem Zahlungseingang ${days.text} Tag vergangen ist`,
      other: `Einrichtung, sobald seit dem Zahlungseingang ${days.text} Tage vergangen sind`,
    }),
  setup: "Einrichtung",
  review: "Prüfung",
  checking: "Ausstehend",
  notes: "Anmerkungen",
  edit: "Bearbeiten",
  saved: "Anmerkungen gespeichert",
  cancel: "Bestellung stornieren",
  withInvoice: "Die Rechnung wird ebenfalls storniert",
  cancelled: "Bestellung storniert",
  givenUp: "Automatisch storniert",
  made: "Umgesetzt",
  unmade: "Noch nicht umgesetzt",
  otherWay: "Zahlungsmittel ändern",
  receipt: "Beleg",
  triedAt: "Versuch",
  by: "Bestellt von",
  keptUntil: "Vorgehalten bis",
  next: "Nächste Zahlung",
  nextPayment: (day: string, amount: string) => `${day}, ${amount}`,
  setUp: "Einrichten",
};
