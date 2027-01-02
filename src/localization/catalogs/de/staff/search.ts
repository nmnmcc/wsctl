import { type Count, pluralOf } from "../../../Plural.ts";
import type { StaffTexts } from "../../en/staff/index.ts";

const plural = pluralOf("de");

export const search: StaffTexts["search"] = {
  label: "Alles durchsuchen",
  found: (count: Count) => plural(count, { one: `${count.text} Ergebnis`, other: `${count.text} Ergebnisse` }),
  pages: "Seiten",
  cards: "Hinterlegte Karten",
  contacts: "Kontakte",
  tooShort: "Mindestens drei Buchstaben",
  nothing: "Keine Ergebnisse",
  all: "Alle Treffer anzeigen",
  allOf: (count: Count) =>
    plural(count, { one: `${count.text} Treffer anzeigen`, other: `Alle ${count.text} Treffer anzeigen` }),
  nouns: { contact: "Kontakt", payment: "Zahlung", card: "Hinterlegte Karte", mistake: "Fehler von wsctl" },
  changed: "Letzte Aktivität",
  atLeast: (count) => `${count}+`,
};
