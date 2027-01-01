import type { CustomerTexts } from "@nmnmcc/wsctl/plugin/catalog";

export const home: CustomerTexts["home"] = {
  title: "Resumen",
  about: (company: string): string => `Productos y soporte de ${company}`,
  websites: "Sitios web",
  websitesAndServices: "Sitios web y servicios",
  website: "Sitio web",
  product: "Producto",
  plan: "Plan",
  space: "Espacio",
  certificate: "Certificado",
  renewal: "Renovación",
  noTickets: "Ninguna solicitud abierta",
  endsOn: (day: string) => `Termina el ${day}`,
};
