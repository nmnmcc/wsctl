import { type Count, pluralOf } from "../../../Plural.ts";
import type { StaffTexts } from "../../en/staff/index.ts";

const plural = pluralOf("de");

export const overview: StaffTexts["overview"] = {
  quiet: "Nichts zu erledigen",
  queue: {
    kind: "Art",
    subject: "Vorgang",
    since: "Wartet seit",
    search: "Nummer, Kundenkonto oder Domain",
    today: "Bis heute",
    week: "Innerhalb von 7 Tagen",
    everyone: "Alle",
    customers: (count) => plural(count, { one: `${count.text} Kundenkonto`, other: `${count.text} Kundenkonten` }),
    byCustomer: "Überfällige Rechnungen nach Kundenkonto",
    byOrder: "Bestellungen nacheinander prüfen",
    permissions: "Anfragen von Rechten",
    assign: "Zuweisen",
    plan: "Fälligkeit ändern",
    planHint: "Ohne Datum: eigene Fälligkeit je Vorgang",
    changed: (count) =>
      plural(count, { one: `${count.text} Vorgang geändert`, other: `${count.text} Vorgänge geändert` }),
    finish: "Als erledigt markieren",
    finished: "Erledigt",
    look: { label: "Ansicht", list: "Liste", beside: "Liste mit Vorschau" },
    open: "Öffnen",
    back: "Alles Wartende",
    gone: "Wartet nicht mehr",
    action: "Aktion",
    time: "Zeit",
  },
  /** The server cannot be reached, and what staff do meanwhile is kept until it can. */
  offline: {
    lost: (time: string) => `Verbindung unterbrochen, Stand ${time}`,
    away: "Verbindung unterbrochen",
    unsent: "Nicht gesendet",
    count: (n: Count) =>
      plural(n, { one: `${n.text} Eintrag nicht gesendet`, other: `${n.text} Einträge nicht gesendet` }),
    kept: "Auf diesem Gerät gespeichert, wird mit der nächsten Verbindung gesendet",
    text: "Text",
    late: "Vielleicht schon angekommen",
    insist: "Trotzdem senden",
    dropped: "Wird von diesem Gerät gelöscht; nicht widerrufbar",
    todos: (n: Count) => plural(n, { one: `${n.text} Aufgabe`, other: `${n.text} Aufgaben` }),
    step: (what: string, name: string) => `${what}: ${name}`,
  },
  notices: {
    title: "Benachrichtigungen",
    none: "Keine Benachrichtigungen",
    given: "Übergeben",
    mentions: "Erwähnungen",
    watched: "Beobachtet",
    system: "System",
    unread: "Ungelesen",
    numbered: (kind, number) => `${kind} ${number}`,
    latestNumber: "Letzte Nummer",
    said: (who, what) => `${who}: ${what}`,
    dailyWork: (day) => `Tägliche Arbeiten, ${day}`,
    /** Of a network issue that they look after. */
    updateDue: (at: string) => `Das nächste Update war bis ${at} zugesagt`,
    settings: "Benachrichtigungen einstellen",
    watch: "Beobachten",
    unwatch: "Nicht mehr beobachten",
  },
  online: {
    staff: "Team online",
    customers: "Kundenkonten online",
    nobody: "Niemand in den letzten 15 Minuten",
    seen: "Zuletzt da",
  },
  newRelease: {
    title: (version: string) => `wsctl ${version} verfügbar`,
    about: (running: string, day: string) => `Erschienen am ${day}; installiert: ${running}`,
    whatIsNew: "Neuerungen",
  },
};
