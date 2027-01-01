import type { SharedMessages } from "@nmnmcc/wsctl/plugin/catalog";

export const metering: SharedMessages["metering"] = {
  title: "Facturación por consumo",
  measured: "Medición",
  used: "Consumido",
  included: "Incluido",
  includedMonthly: "Incluido al mes",
  perUnit: (price: string, unit: string) => `${price} / ${unit}`,
  beyond: (price: string, quantity: string) => `${price} por encima de ${quantity}`,
  cost: "Importe",
  untilNow: "Este mes hasta ahora",
  period: "Periodo",
  past: "Consumo anterior",
  limit: "Límite mensual",
  limitHint: "Sin los impuestos que se añaden",
  noLimit: "Sin límite",
  tellsAt: (amount: string) => `Correo electrónico al llegar a ${amount}`,
  stopsAt: (amount: string) => `Suspensión al llegar a ${amount}`,
  stops: "Suspender al llegar al límite",
  setLimit: "Fijar límite",
  schemes: { graduated: "Cada tramo a su propio precio", reached: "Todo al precio del tramo alcanzado" },
};
