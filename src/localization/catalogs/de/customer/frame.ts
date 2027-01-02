import type { CustomerTexts } from "../../en/customer/index.ts";

export const frame: CustomerTexts["frame"] = {
  history: "Verlauf",
  areas: {
    products: "Produkte",
    billing: "Abrechnung",
    support: "Support",
    account: "Konto",
  },
  terms: "Geschäftsbedingungen",
  mailsIn: (language) => `E-Mails und Dokumente: ${language}`,
  switchAccount: "Konto wechseln",
  privacy: "Datenschutzerklärung",
  accept: <A>(terms: A, privacy: A | null): ReadonlyArray<A | string> =>
    privacy === null ? [terms, " akzeptieren"] : [terms, " und ", privacy, " akzeptieren"],
  privacyChoices: "Datenschutz-Einstellungen",
  closedToOthers: "Für die Kundschaft geschlossen, für das Team offen",
  cannotOrder: (account) => `Keine Berechtigung für Bestellungen im Konto ${account}`,
  closeIssue: (issue: string): string => `Hinweis schließen: ${issue}`,
  unverified: "E-Mail-Adresse nicht bestätigt",
  sendAgain: "Link erneut senden",
  sent: "Link gesendet",
  /** What stands above every page while staff see the account as its customer does. */
  errand: {
    title: "Zugriff des Teams",
    readOnly: "Nur Lesen",
    mayChange: "Mit Änderungen",
    left: (time: string) => `noch ${time}`,
    allow: "Änderungen erlauben",
    end: "Beenden",
  },
};
