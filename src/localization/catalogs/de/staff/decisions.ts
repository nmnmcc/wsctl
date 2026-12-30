import type { StaffTexts } from "../../en/staff/index.ts";

export const decisions: StaffTexts["decisions"] = {
  who: "Wer entscheidet",
  what: "Entscheidung",
  plugins: "Erweiterungen",
  nobody: "Keine Erweiterung",
  off: "Aus",
  lately: "Letzte 30 Tage",
  made: "Letzte Entscheidungen",
  by: "Von Erweiterungen entschieden",
  plugin: "Erweiterung",
  about: "Vorgang",
  decided: "Entschieden",
  empty: "Bisher hat keine Erweiterung etwas entschieden",
  instead: (usual) => `statt ${usual}`,
  withSetup: (price, setup) => `${price} und ${setup} für die Einrichtung`,
  withRenewal: (first, renewal) => `${first}, danach ${renewal} je Verlängerung`,
  until: (day) => `Wartet bis ${day}`,
  points: {
    Product: "Preis eines Produkts",
    Domain: "Preis einer Domain",
    Change: "Preis eines Tarifwechsels",
    Cart: "Summe einer Bestellung",
    Commission: "Provision eines Partners",
    LateFee: "Mahngebühr",
    Suspension: "Sperrung eines Dienstes",
  },
};
