import type { StaffTexts } from "../../en/staff/index.ts";

export const decisions: StaffTexts["decisions"] = {
  who: "Qui décide",
  what: "Décision",
  plugins: "Extensions",
  nobody: "Aucune extension",
  off: "Désactivée",
  lately: "30 derniers jours",
  made: "Dernières décisions",
  by: "Décidé par des extensions",
  plugin: "Extension",
  about: "Élément",
  decided: "Décidé",
  empty: "Aucune extension n’a encore rien décidé",
  instead: (usual) => `au lieu de ${usual}`,
  withSetup: (price, setup) => `${price} et ${setup} d’installation`,
  withRenewal: (first, renewal) => `${first}, puis ${renewal} par renouvellement`,
  until: (day) => `En attente jusqu’au ${day}`,
  points: {
    Product: "Prix d’un produit",
    Domain: "Prix d’un nom de domaine",
    Change: "Prix d’un changement de formule",
    Cart: "Total d’une commande",
    Commission: "Commission d’un affilié",
    LateFee: "Frais de retard",
    Suspension: "Suspension d’un service",
  },
};
