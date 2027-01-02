import type { CustomerTexts } from "../../en/customer/index.ts";
import { de } from "../elision.ts";

export const home: CustomerTexts["home"] = {
  title: "Vue d’ensemble",
  about: (company: string): string => `Produits et assistance ${de(company)}`,
  websites: "Sites web",
  websitesAndServices: "Sites web et services",
  website: "Site web",
  product: "Produit",
  plan: "Formule",
  space: "Espace disque",
  certificate: "Certificat",
  renewal: "Renouvellement",
  noTickets: "Aucune demande en cours",
  endsOn: (day: string) => `Prend fin le ${day}`,
};
