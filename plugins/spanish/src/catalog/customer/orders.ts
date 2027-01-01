import type { CustomerTexts } from "@nmnmcc/wsctl/plugin/catalog";

import { plural } from "../plural.ts";

export const orders: CustomerTexts["orders"] = {
  order: "Número",
  all: "Todos",
  part: "Estado",
  parts: { open: "En curso", done: "Completados", withdrawn: "Cancelados" },
  search: "Número, contenido",
  contents: "Contenido",
  product: "Producto",
  /** Said on the day of the order. */
  received: "Pedido recibido",
  /** What the money of a transfer is waited for. */
  afterTransfer: (amount: string): string => `El pedido continúa al recibir ${amount}`,
  cycle: "Periodo",
  invoice: "Factura",
  empty: "Ningún pedido",
  title: (number: string) => `Pedido ${number}`,
  onceArrived: "Activación en cuanto llegue el pago",
  onceWaited: (days) =>
    plural(days, {
      one: `Activación ${days.text} día después del pago`,
      many: `Activación ${days.text} de días después del pago`,
      other: `Activación ${days.text} días después del pago`,
    }),
  setup: "Activación",
  review: "Revisión",
  checking: "En espera",
  notes: "Notas",
  edit: "Editar",
  saved: "Notas guardadas",
  cancel: "Cancelar pedido",
  withInvoice: "También se anula su factura",
  cancelled: "Pedido cancelado",
  made: "Aplicado",
  unmade: "Aún sin aplicar",
  otherWay: "Cambiar el método de pago",
  receipt: "Recibo",
  triedAt: "Último intento",
  by: "Pedido por",
  keptUntil: "Reservado hasta",
  next: "Próximo pago",
  nextPayment: (day: string, amount: string) => `${day}, ${amount}`,
  setUp: "Configurar",
};
