import { pluralOf } from "../../../Plural.ts";
/** What private customers read when they withdraw from a contract, and before they order. */
import type { CustomerTexts } from "../../en/customer/index.ts";

const plural = pluralOf("de");

export const withdrawals: CustomerTexts["withdrawals"] = {
  link: "Vertrag widerrufen",
  confirm: "Widerruf bestätigen",
  right: "Widerrufsrecht",
  until: "Möglich bis",
  empty: "Kein widerruflicher Vertrag",
  made: "Widerrufe",
  madeAt: "Abgesendet",
  signIn: "Zum Widerrufen eines Vertrags anmelden",
  used: "Verbraucht",
  paid: "Bezahlt",
  receipt: "Eingangsbestätigung an",
  by: "Name",
  received: "Widerruf eingegangen",
  instructions: "Widerrufsbelehrung",
  waiting: "Beginnt nach der Widerrufsfrist",
  beginNow: "Jetzt beginnen",
  begun: "Beginn verlangt",
  otherwise: "Sonst beginnt die Bestellung nach der Widerrufsfrist",
  must: "Für diese Bestellung nötig",
  order: (order) => `Bestellung ${order}`,
  exempt: (names) => `Kein Widerrufsrecht: ${names}`,
  countries: (names) => `Gilt in: ${names}`,
  days: (n) => plural(n, { one: `Widerrufsrecht: ${n.text} Tag`, other: `Widerrufsrecht: ${n.text} Tage` }),
  kind: {
    service: "Bestellung",
    change: "Tarifwechsel",
    renewal: "Verlängerung",
    domain: "Domain",
    domain_renewal: "Domainverlängerung",
  },
  standing: { open: "Möglich", done: "Vollständig erbracht", exempt: "Kein Widerrufsrecht", ended: "Beendet" },
};
