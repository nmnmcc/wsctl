/** What the pages for customers and those for staff have in common. */
import type { SharedMessages } from "../../Messages.ts";
import { common } from "./common.ts";
import { document } from "./document.ts";
import { entrance } from "./entrance.ts";
import { metering } from "./metering.ts";
import { activity, credit, device, invoice, objection, records, suspension } from "./records.ts";
import { registry } from "./registry.ts";
import { denial, rule } from "./rules.ts";
import { statement } from "./statement.ts";
import { vocabulary } from "./vocabulary.ts";

export const shared: SharedMessages = {
  activity,
  others: {
    title: "Dienste anderer",
    provider: "Anbieter",
    data: "Daten",
    learnt: {
      visits: "Cookies und besuchte Seiten",
      orders: "Bezahlte Bestellungen ohne Namen",
      person: "Name und E-Mail-Adresse",
    },
    allow: "Erlauben",
    decline: "Ablehnen",
  },
  siteClosing: {
    title: "Wartung",
    unopened: "Noch nicht geöffnet",
    start: "Beginn",
    end: "Ende",
    planned: (when) => `Wartung: ${when}`,
    from: (moment) => `Wartung ab ${moment}`,
  },
  common,
  credit,
  denial,
  device,
  document,
  entrance,
  invoice,
  license: {
    title: "Lizenz",
    key: "Lizenzschlüssel",
    place: "Läuft unter",
    unused: "Noch nicht in Gebrauch",
    anywhere: "Beliebiger Ort",
    since: "Seit",
    checkedAt: "Letzte Prüfung",
    movesLeft: "Freigaben, die dieses Jahr übrig sind",
    release: "Freigeben",
    released: "Lizenz freigegeben",
    releaseQuestion: "Lizenz freigeben",
    releaseConsequence: "Die Lizenz gehört dann zum nächsten Ort, an dem die Software sie prüft",
    mark: { domain: "Domain", address: "IP-Adresse", directory: "Ordner" },
  },
  machine: {
    title: "Maschine",
    on: "Eingeschaltet",
    off: "Ausgeschaltet",
    processors: "Prozessoren",
    memory: "Arbeitsspeicher",
    disk: "Festplatte",
    system: "System",
    reinstallQuestion: (name) => `${name} neu installieren`,
    reinstallConsequence: "Löscht alle Daten auf den Datenträgern; die Adresse bleibt",
    sshKey: "SSH-Schlüssel",
    network: "Netzwerk",
    allowed: "Zugelassen",
    blocked: "Gesperrt",
    nothingToChoose: "Keine Auswahl vorhanden",
  },
  metering,
  network: {
    availability: "Verfügbarkeit in 90 Tagen",
    fine: "Keine Störung",
    on: (state, days) => `${state}: ${days}`,
  },
  objection,
  records,
  registry,
  rights: {
    role: "Rolle",
    permissions: "Rechte",
    scope: "Bereich",
    whole: "Alles",
    until: "Zugang bis",
    untilDay: (day) => `bis ${day}`,
    needsSecondStep: "Anmeldung in zwei Schritten erforderlich",
    twoStep: "Anmeldung in zwei Schritten",
    on: "Ein",
    off: "Aus",
    owner: "Kontoinhaber/‑in",
    inArea: (area, permissions) => `${area}: ${permissions}`,
  },
  rule,
  statement,
  suspension,
  terms: {
    title: "Geschäftsbedingungen",
    version: (day) => `Version vom ${day}`,
    elsewhere: "Auf einer anderen Website",
    accepted: (moment) => `Akzeptiert am ${moment}`,
  },
  vocabulary,
};
