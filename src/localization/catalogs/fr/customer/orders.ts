import { pluralOf } from "../../../Plural.ts";
import type { CustomerTexts } from "../../en/customer/index.ts";

const plural = pluralOf("fr");

export const orders: CustomerTexts["orders"] = {
  order: "Numéro",
  all: "Toutes",
  part: "État",
  parts: { open: "En cours", done: "Terminées", withdrawn: "Annulées" },
  search: "Numéro, contenu",
  contents: "Contenu",
  product: "Produit",
  placed: "Commande",
  /** Said on the day of the order. */
  received: "Commande reçue",
  /** What the money of a transfer is waited for. */
  afterTransfer: (amount: string): string => `Exécution dès réception de ${amount}`,
  cycle: "Durée",
  invoice: "Facture",
  empty: "Aucune commande",
  title: (number: string) => `Commande ${number}`,
  onceArrived: "Mise en service dès réception du paiement",
  onceWaited: (days) =>
    plural(days, {
      one: `Mise en service ${days.text} jour après réception du paiement`,
      many: `Mise en service ${days.text} jours après réception du paiement`,
      other: `Mise en service ${days.text} jours après réception du paiement`,
    }),
  setup: "Mise en service",
  review: "Vérification",
  checking: "En attente",
  notes: "Remarques",
  edit: "Modifier",
  saved: "Remarques enregistrées",
  cancel: "Annuler la commande",
  withInvoice: "La facture est également annulée",
  cancelled: "Commande annulée",
  givenUp: "Annulation automatique",
  made: "Effectué",
  unmade: "Pas encore effectué",
  otherWay: "Changer de moyen de paiement",
  receipt: "Reçu",
  triedAt: "Tentative",
  by: "Commandé par",
  keptUntil: "Conservée jusqu’au",
  next: "Prochain paiement",
  nextPayment: (day: string, amount: string) => `${day}, ${amount}`,
  setUp: "Configurer",
};
