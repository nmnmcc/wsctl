import type { CustomerTexts } from "../../en/customer/index.ts";

export const progress: CustomerTexts["progress"] = {
  title: "Avancement",
  task: "Tâche",
  by: "Par",
  steps: { payment: "Paiement", review: "Vérification", done: "Terminé" },
  payment: (amount) => `Paiement de ${amount}`,
  review: (order) => `Vérification de la commande ${order}`,
  domain: (target) => `Pointage du domaine vers ${target}`,
  unlock: (domain) => `Levée du verrou de transfert de ${domain} auprès du bureau d’enregistrement actuel`,
  waiting: "Pas commencé",
  missing: "Manquant",
  underWay: "En cours",
  /** Who does it has failed at it, and knows that. */
  delayed: "Retardé",
  delayedBy: (company: string) => `Retardé ; ${company} est au courant et s’en occupe`,
  done: "Terminé",
};
