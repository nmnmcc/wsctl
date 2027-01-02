import type { CustomerTexts } from "../../en/customer/index.ts";

export const progress: CustomerTexts["progress"] = {
  title: "Fortschritt",
  task: "Aufgabe",
  by: "Durch",
  steps: { payment: "Zahlung", review: "Prüfung", done: "Fertig" },
  payment: (amount) => `Zahlung von ${amount}`,
  review: (order) => `Prüfung der Bestellung ${order}`,
  domain: (target) => `Umstellung der Domain auf ${target}`,
  unlock: (domain) => `Aufhebung der Transfersperre von ${domain} beim bisherigen Registrar`,
  waiting: "Nicht begonnen",
  missing: "Fehlt",
  underWay: "Läuft",
  /** Who does it has failed at it, and knows that. */
  delayed: "Verzögert",
  delayedBy: (company: string) => `Verzögert; ${company} weiß Bescheid und kümmert sich darum`,
  done: "Erledigt",
};
