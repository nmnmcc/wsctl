import { type Count, pluralOf } from "../../../Plural.ts";
import type { StaffTexts } from "../../en/staff/index.ts";

const plural = pluralOf("fr");

export const search: StaffTexts["search"] = {
  label: "Rechercher partout",
  found: (count: Count) =>
    plural(count, {
      one: `${count.text} résultat`,
      many: `${count.text} de résultats`,
      other: `${count.text} résultats`,
    }),
  pages: "Pages",
  cards: "Cartes enregistrées",
  contacts: "Contacts",
  tooShort: "Trois lettres au moins",
  nothing: "Aucun résultat",
  all: "Afficher tous les résultats",
  allOf: (count) => `Afficher les ${count} résultats`,
  nouns: { contact: "Contact", payment: "Paiement", card: "Carte enregistrée", mistake: "Erreur de wsctl" },
  changed: "Dernière activité",
  atLeast: (count) => `${count}+`,
};
