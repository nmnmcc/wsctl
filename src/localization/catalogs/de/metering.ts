import type { MeteringWords } from "../en/metering.ts";

export const metering: MeteringWords = {
  title: "Abrechnung nach Verbrauch",
  measured: "Messwert",
  used: "Verbraucht",
  included: "Enthalten",
  includedMonthly: "Im Monat enthalten",
  each: {
    disk: (price: string) => `${price} pro GB und Monat`,
    traffic: (price: string) => `${price} pro GB`,
    websites: (price: string) => `${price} pro Website und Monat`,
    mailboxes: (price: string) => `${price} pro Postfach und Monat`,
    databases: (price: string) => `${price} pro Datenbank und Monat`,
  },
  beyond: (price: string, quantity: string) => `${price} über ${quantity}`,
  cost: "Kosten",
  untilNow: "Dieser Monat bis jetzt",
  period: "Zeitraum",
  past: "Früherer Verbrauch",
  limit: "Verbrauchsgrenze pro Monat",
  limitHint: "Ohne Steuern, die hinzukommen",
  noLimit: "Keine Grenze",
  tellsAt: (amount: string) => `${amount}, dann eine E-Mail`,
  stopsAt: (amount: string) => `${amount}, dann gesperrt`,
  stops: "Beim Erreichen sperren",
  setLimit: "Verbrauchsgrenze festlegen",
  schemes: { graduated: "Jede Stufe zu ihrem Preis", reached: "Alles zum Preis der erreichten Stufe" },
};
