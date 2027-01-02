/** What private customers read when they withdraw from a contract, and before they order. */
import type { CustomerTexts } from "@nmnmcc/wsctl/plugin/catalog";

import { plural } from "../plural.ts";

export const withdrawals: CustomerTexts["withdrawals"] = {
  link: "Desistir del contrato",
  confirm: "Confirmar desistimiento",
  right: "Derecho de desistimiento",
  until: "Posible hasta",
  empty: "Ningún contrato del que desistir",
  made: "Desistimientos",
  madeAt: "Enviado",
  signIn: "Iniciar sesión para desistir de un contrato",
  used: "Usado",
  setup: "Cuota de alta, retenida",
  paid: "Pagado",
  receipt: "Acuse de recibo a",
  by: "Nombre",
  received: "Desistimiento recibido",
  instructions: "Información sobre el desistimiento",
  waiting: "Empieza después del plazo de desistimiento",
  starts: (day) => `Empieza el ${day}`,
  beginNow: "Empezar ahora",
  begun: "Inicio solicitado",
  otherwise: (day, unreserved) =>
    unreserved === null
      ? `De lo contrario, el pedido no empieza antes del ${day}`
      : `De lo contrario, el pedido no empieza antes del ${day}. Sin registro ni reserva hasta entonces: ${unreserved}`,
  must: "Necesario para este pedido",
  order: (order) => `Pedido ${order}`,
  exempt: (names) => `Sin derecho de desistimiento: ${names}`,
  countries: (names) => `Válido en: ${names}`,
  days: (n) =>
    plural(n, {
      one: `Derecho de desistimiento: ${n.text} día`,
      many: `Derecho de desistimiento: ${n.text} de días`,
      other: `Derecho de desistimiento: ${n.text} días`,
    }),
  kind: {
    service: "Pedido",
    change: "Cambio de plan",
    renewal: "Renovación",
    domain: "Dominio",
    domain_renewal: "Renovación de dominio",
  },
  standing: {
    open: "Posible",
    done: "Prestado por completo",
    exempt: "Sin derecho de desistimiento",
    ended: "Finalizado",
  },
};
