import { pluralOf } from "../../../Plural.ts";
/** What private customers read when they withdraw from a contract, and before they order. */
import type { CustomerTexts } from "../../en/customer/index.ts";

const plural = pluralOf("fr");

export const withdrawals: CustomerTexts["withdrawals"] = {
  link: "Renoncer au contrat ici",
  confirm: "Confirmer la rétractation",
  right: "Droit de rétractation",
  until: "Possible jusqu’au",
  empty: "Aucun contrat ouvrant droit à rétractation",
  made: "Rétractations",
  madeAt: "Envoyée le",
  signIn: "Se connecter pour renoncer à un contrat",
  used: "Utilisé",
  setup: "Frais d’installation, conservés",
  paid: "Payé",
  receipt: "Accusé de réception à",
  by: "Nom",
  received: "Rétractation reçue",
  instructions: "Informations sur la rétractation",
  waiting: "Commence après le délai de rétractation",
  starts: (day) => `Commence le ${day}`,
  beginNow: "Commencer maintenant",
  begun: "Début demandé",
  otherwise: (day, unreserved) =>
    unreserved === null
      ? `Sinon, la commande commence au plus tôt le ${day}`
      : `Sinon, la commande commence au plus tôt le ${day}. Ni enregistré ni réservé d’ici là : ${unreserved}`,
  must: "Nécessaire pour cette commande",
  order: (order) => `Commande ${order}`,
  exempt: (names) => `Aucun droit de rétractation : ${names}`,
  countries: (names) => `Applicable dans : ${names}`,
  days: (n) =>
    plural(n, {
      one: `Droit de rétractation : ${n.text} jour`,
      many: `Droit de rétractation : ${n.text} de jours`,
      other: `Droit de rétractation : ${n.text} jours`,
    }),
  kind: {
    service: "Commande",
    change: "Changement de formule",
    renewal: "Renouvellement",
    domain: "Domaine",
    domain_renewal: "Renouvellement de domaine",
  },
  standing: { open: "Possible", done: "Entièrement exécuté", exempt: "Aucun droit de rétractation", ended: "Terminé" },
};
