import { type Count, pluralOf } from "../../../Plural.ts";
import type { StaffTexts } from "../../en/staff/index.ts";

const plural = pluralOf("de");

export const health: StaffTexts["health"] = {
  health: {
    well: "Alles in Ordnung",
    fine: "In Ordnung",
    problems: (count) => plural(count, { one: `${count.text} Problem`, other: `${count.text} Probleme` }),
    check: {
      WorkPaused: "Arbeit im Hintergrund",
      RestoreFailed: "Tests der Wiederherstellung (Datenbank und Dateien)",
      BackupDirectoryClosed: "Verzeichnis für Backups",
      SecretsLost: "Schlüssel der hinterlegten Geheimnisse",
      KeyReplaced: "Alter Schlüssel der hinterlegten Geheimnisse",
      ServerSilent: "Server",
      DailyWorkLate: "Tägliche Arbeiten",
      JobsWaiting: "Wartezeit der Aufgaben",
      MailsOnlyLogged: "Mailserver",
      MailsNotSent: "Versand der E-Mails",
      MailsReturned: "Zustellung der E-Mails",
      WorkFailed: "Abschluss der Aufgaben",
      SystemSilent: "Verbundene Systeme",
      UseUnknown: "Verbrauch der Dienste",
      FilesUnavailable: "Dateien zum Herunterladen",
      HookFailing: "Benachrichtigungen",
      KeyEnding: "API-Schlüssel",
      SecretEnding: "Zugangsdaten der Verbindungen",
      TestMode: "Zahlungsanbieter und Registrare",
      BackupLate: "Sicherungen",
      StorageClosed: "Dateiablage",
      ScannerSilent: "Virenscanner",
      VariableUnknown: "Umgebungsvariablen",
      DiskFull: "Speicherplatz",
      MailServerClosed: "Zugang zum Mailserver",
      SenderUnproven: "SPF, DKIM und DMARC",
      SenderDoubted: "Ergebnisse der Test-E-Mails",
      TrialLost: "Eingang der Test-E-Mails",
      FundsShort: "Guthaben bei Registraren",
      ProxyUnknown: "Webserver vor wsctl",
      ClocksApart: "Uhren",
      OneStepOnly: "Anmeldung in zwei Schritten bei vollem Zugriff",
      TaskHeldBack: "Obergrenzen der täglichen Arbeiten",
    },
    KeyReplaced: (what: string) =>
      `Noch mit dem alten Schlüssel in WSCTL_SECRET_KEY verschlüsselt: ${what}. Mit wsctl reseal auf den neuen umstellen`,
    SecretsLost: {
      text: (what: string) =>
        `Nicht mehr lesbar, da der Schlüssel in WSCTL_SECRET_KEY fehlt: ${what}. Schlüssel wieder eintragen oder neu eingeben`,
      connections: (count: Count) =>
        plural(count, { one: `${count.text} Verbindung`, other: `${count.text} Verbindungen` }),
      services: (count: Count) =>
        plural(count, { one: `${count.text} Passwort eines Dienstes`, other: `${count.text} Passwörter von Diensten` }),
      people: (count: Count) =>
        plural(count, { one: `${count.text} Authenticator oder PIN`, other: `${count.text} Authenticatoren und PINs` }),
      others: (count: Count) =>
        plural(count, { one: `${count.text} weiteres Geheimnis`, other: `${count.text} weitere Geheimnisse` }),
    },
    ServerSilent: (name: string, checks: string, moment: string) =>
      `Server „${name}“ seit ${moment} nicht erreichbar: ${checks}`,
    DailyWorkLate: {
      never: "Tägliche Arbeiten noch nie erledigt; bis dahin keine Rechnungen, Mahnungen oder Sperrungen",
      since: (moment: string) =>
        `Tägliche Arbeiten zuletzt am ${moment} erledigt; seitdem keine Rechnungen, Mahnungen oder Sperrungen`,
    },
    JobsWaiting: (jobs: Count, moment: string) =>
      plural(jobs, {
        one: `${jobs.text} Aufgabe wartet seit ${moment}`,
        other: `${jobs.text} Aufgaben warten, die älteste seit ${moment}`,
      }),
    MailsOnlyLogged: "Kein Mailserver; E-Mails nur im Protokoll des Programms",
    MailsNotSent: (mails: Count) =>
      plural(mails, {
        one: `${mails.text} E-Mail der letzten 7 Tage nicht gesendet`,
        other: `${mails.text} E-Mails der letzten 7 Tage nicht gesendet`,
      }),
    MailsReturned: (mails: Count) =>
      plural(mails, {
        one: `${mails.text} E-Mail der letzten 7 Tage zurückgekommen`,
        other: `${mails.text} E-Mails der letzten 7 Tage zurückgekommen`,
      }),
    WorkFailed: (jobs: Count) =>
      plural(jobs, { one: `${jobs.text} fehlgeschlagene Aufgabe`, other: `${jobs.text} fehlgeschlagene Aufgaben` }),
    SystemSilent: (name: string, calls: Count) =>
      plural(calls, {
        one: `${name} antwortet nicht; ${calls.text} fehlgeschlagener Aufruf innerhalb eines Tages`,
        other: `${name} antwortet nicht; ${calls.text} fehlgeschlagene Aufrufe innerhalb eines Tages`,
      }),
    UseUnknown: (services: Count) =>
      plural(services, {
        one: `Verbrauch von ${services.text} Dienst seit zwei Tagen unbekannt, ohne Angabe des Servers nicht berechnet`,
        other: `Verbrauch von ${services.text} Diensten seit zwei Tagen unbekannt, ohne Angabe der Server nicht berechnet`,
      }),
    FilesUnavailable: (files: Count) =>
      plural(files, {
        one: `${files.text} Datei lässt sich nicht herunterladen`,
        other: `${files.text} Dateien lassen sich nicht herunterladen`,
      }),
    HookFailing: (name: string, moment: string) => `Benachrichtigung „${name}“ seit ${moment} nicht zugestellt`,
    KeyEnding: {
      soon: (name: string, owner: string, moment: string) =>
        `API-Schlüssel „${name}“ von ${owner} läuft am ${moment} ab`,
      over: (name: string, owner: string, moment: string) =>
        `API-Schlüssel „${name}“ von ${owner} am ${moment} abgelaufen`,
    },
    SecretEnding: {
      soon: (name: string, day: string) => `Zugangsdaten von ${name} laufen am ${day} ab`,
      over: (name: string, day: string) => `Zugangsdaten von ${name} am ${day} abgelaufen`,
    },
    TestMode: (name: string) => `${name} im Testmodus`,
    BackupLate: {
      none: "Keine Sicherung eingerichtet; alle Rechnungen und Kundendaten liegen auf einem Datenträger",
      never: "Noch keine Sicherung, obwohl eine fällig ist",
      since: (moment: string) => `Letzte Sicherung am ${moment}; die nächste ist überfällig`,
    },
    TaskHeldBack: (task: string, count: string, limit: string) =>
      `${task}: ${count} Einträge, Obergrenze ${limit}; wartet auf Freigabe`,
    OneStepOnly: (admins: Count) =>
      plural(admins, {
        one: `${admins.text} Administrationskonto mit vollem Zugriff nur mit Passwort geschützt`,
        other: `${admins.text} Administrationskonten mit vollem Zugriff nur mit Passwort geschützt`,
      }),
    StorageClosed: {
      here: (detail: string) => `Dateien lassen sich auf diesem Server nicht speichern (${detail})`,
      at: (store: string, detail: string) => `Dateien lassen sich in „${store}“ nicht speichern (${detail})`,
    },
    ScannerSilent: (detail: string) =>
      `Virenscanner antwortet nicht; hochgeladene Dateien warten auf ihre Prüfung (${detail})`,
    VariableUnknown: (names: string) => `wsctl unbekannt und ohne Wirkung: ${names}`,
    DiskFull: (free: string, size: string) =>
      `Nur ${free} von ${size} frei auf dem Datenträger mit den Dateien von wsctl`,
    BackupDirectoryClosed: (detail: string) => `In das Verzeichnis für Backups lässt sich nichts schreiben (${detail})`,
    MailServerClosed: (server: string, detail: string) => `Kein Zugang zum Mailserver ${server} (${detail})`,
    SenderUnproven: (domain: string, records: string) => `Kein Eintrag für ${records} im DNS von ${domain}`,
    SenderDoubted: (domain: string, proofs: string) =>
      `${proofs} bei der letzten Test-E-Mail von ${domain} nicht bestanden`,
    TrialLost: (domain: string, recipient: string, sent: string) =>
      `Test-E-Mail von ${domain} nicht im Posteingang von ${recipient}, gesendet: ${sent}`,
    FundsShort: (registrar: string) =>
      `Guthaben bei ${registrar} zu niedrig für die Verlängerungen der nächsten 30 Tage`,
    ProxyUnknown: "Webserver vor wsctl fehlt in WSCTL_TRUSTED_PROXIES; alle Besuche haben dieselbe Adresse",
    ClocksApart: (seconds: Count) =>
      plural(seconds, {
        one: `Uhren von wsctl und seiner Datenbank weichen um ${seconds.text} Sekunde ab`,
        other: `Uhren von wsctl und seiner Datenbank weichen um ${seconds.text} Sekunden ab`,
      }),
    WorkPaused: (moment: string) =>
      `Angehalten, seit die Sicherung vom ${moment} wiederhergestellt wurde; bis zur Fortsetzung keine E-Mails, Abbuchungen oder Änderungen an Servern`,
    resume: "Arbeit fortsetzen",
    resumeConsequence:
      "Wartende Aufgaben beginnen sofort; E-Mails aus der Zeit vor der Sicherung gehen eventuell ein zweites Mal hinaus",
    resumed: "Arbeit fortgesetzt",
    RestoreFailed: {
      trouble: (moment: string, why: string) => `Sicherung vom ${moment} im Test nicht wiederhergestellt (${why})`,
      lost: (files: Count, moment: string) =>
        plural(files, {
          one: `${files.text} Datei fehlt in der Sicherung vom ${moment}`,
          other: `${files.text} Dateien fehlen in der Sicherung vom ${moment}`,
        }),
    },
    copy: "Als JSON kopieren",
    download: "Herunterladen (JSON)",
    checkAgain: "Erneut prüfen",
    checked: "Alle Systeme geprüft",
    systems: "Angebundene Systeme",
    part: "Komponente",
    unasked: "Noch nicht geprüft",
    day: "Letzte 24 Stunden",
    steady: "In den letzten 24 Stunden jede Prüfung beantwortet",
    silent: (slots: Count) =>
      plural(slots, {
        one: `Keine Antwort in ${slots.text} halben Stunde der letzten 24 Stunden`,
        other: `Keine Antwort in ${slots.text} halben Stunden der letzten 24 Stunden`,
      }),
    response: "Antwortzeit",
    checkedAt: "Letzte Prüfung",
    at: (server: string, part: string) => `${server}: ${part}`,
    wrong: "Problem",
    value: "Wert",
    lastTime: "Zuletzt",
    waiting: (jobs: Count) => plural(jobs, { one: `${jobs.text} wartet`, other: `${jobs.text} warten` }),
    sized: (value: string, detail: string) => `${value}, ${detail}`,
    vitals: "Diese Installation",
    engine: "Laufzeitumgebung",
    commit: "Commit",
    disk: "Freier Speicherplatz",
    ofDisk: (free: string, size: string) => `${free} von ${size}`,
    dailyWork: "Letzte tägliche Arbeiten",
    noDailyWork: "Nie",
    database: "Größe der Datenbank",
    allFiles: "Dateien",
    files: (files: Count, size: string) =>
      plural(files, { one: `${files.text} Datei, ${size}`, other: `${files.text} Dateien, ${size}` }),
    jobs: "Wartende Aufgaben",
    lastBackup: "Letzte Sicherung",
    noBackup: "Noch keine abgeschlossen",
    backupKey: "Privater Schlüssel der Sicherungen bestätigt",
    planBackups: "Sicherungen einrichten",
    lastUpdate: "Letzte Aktualisierung",
    fromTo: (from: string | null, to: string) =>
      from === null ? `die Erweiterungen von ${to}` : `von ${from} auf ${to}`,
    backupBefore: "Sicherung vor dem letzten Update",
  },
  first: {
    all: "Alle Schritte",
    required: "Erforderlich",
    done: "Eingerichtet",
    later: "Optional",
    open: "Nicht eingerichtet",
    item: "Bereich",
    now: "Aktueller Wert",
    changed: "Geändert",
    ofAll: (done, all) => `${done} / ${all}`,
    on: "An",
    off: "Aus",
    store: "Shop",
    stores: { open: "Geöffnet", closed: "Geschlossen", unopened: "Nicht geöffnet" },
    openStore: "Shop öffnen",
    opened: "Shop geöffnet",
    importing: "Serverkonten importieren",
    moving: "Umzug von einem anderen System",
    version: "Version",
    company: {
      details: "Angaben",
      taxes: "Steuern",
      rate: "Regelsatz",
      vat: "Umsatzsteuer berechnen",
      ours: "Der eigene Satz",
      logo: "Logo",
      file: "Datei",
    },
    mail: { sending: "Versand", connection: "Verbindung", dns: "DNS" },
    payment: { kind: "Art", automatic: "Automatische Zahlung", charges: "Möglich", never: "Nein", on: "Verwenden" },
    product: { about: "Produkt", cycle: "Abrechnungszeitraum", addCycle: "Zeitraum hinzufügen", setup: "Einrichtung" },
    test: "Testmodus",
    /** What of a step is not there yet. */
    lacks: (what) => `Fehlt: ${what}`,
    missing: { unionTaxes: "andere EU-Staaten", serverAnswer: "Verbindung", extensionPrice: "Preis" },
    left: (steps: Count) =>
      plural(steps, {
        one: `${steps.text} erforderlicher Schritt offen`,
        other: `${steps.text} erforderliche Schritte offen`,
      }),
    go: "Erste Schritte anzeigen",
    step: {
      company: "Unternehmen",
      security: "Anmeldung in zwei Schritten",
      mail: "E-Mails",
      currencies: "Währungen",
      payment: "Zahlungsmittel",
      server: "Server",
      product: "Produkte",
      registrar: "Registrare",
      extensions: "Domainendungen",
      backups: "Sicherungen",
      colleagues: "Team",
    },
  },
};
