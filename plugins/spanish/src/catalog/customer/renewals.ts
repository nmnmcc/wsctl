import type { CustomerTexts } from "@nmnmcc/wsctl/plugin/catalog";

export const renewals: CustomerTexts["renewals"] = {
  product: "Producto",
  day: "Fecha",
  automatic: "Renovación automática",
  turnedOn: (name: string) => `${name}: renovación automática activada`,
  turnedOff: (name: string) => `${name}: renovación automática desactivada`,
  domain: "Dominio",
  empty: "Ninguna renovación",
  nextCharge: "Próximo cobro",
  inAYear: "Total de 12 meses",
  monthly: (currency: string) => `Por mes, ${currency}`,
  times: (count: string, price: string) => `${count} × ${price}`,
  total: "Total",
  form: {
    title: (name: string) => `Renovar ${name}`,
    several: (count: string) => `Renovar ${count} productos`,
    until: "Pagado hasta",
    otherWay: "Otro método de pago",
    tooEarly: "No se puede renovar hoy",
    invoiced: "Factura aún sin pagar",
    renewed: (name: string) => `Renovado: ${name}`,
    invoice: "Factura",
  },
};
