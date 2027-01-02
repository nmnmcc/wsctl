import type { CustomerTexts } from "@nmnmcc/wsctl/plugin/catalog";

export const progress: CustomerTexts["progress"] = {
  title: "Progreso",
  task: "Tarea",
  by: "Por",
  steps: { payment: "Pago", review: "Revisión", done: "Listo" },
  payment: (amount) => `Pago de ${amount}`,
  review: (order) => `Revisión del pedido ${order}`,
  domain: (target) => `Dirigir el dominio a ${target}`,
  unlock: (domain) => `Retirada del bloqueo de transferencia de ${domain} en el registrador actual`,
  waiting: "Sin empezar",
  missing: "Falta",
  underWay: "En curso",
  /** Who does it has failed at it, and knows that. */
  delayed: "Con retraso",
  delayedBy: (company: string) => `Con retraso; ${company} ya lo sabe y lo está revisando`,
  done: "Listo",
};
