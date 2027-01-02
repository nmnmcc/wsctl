import type { CustomerTexts } from "../../en/customer/index.ts";

export const frame: CustomerTexts["frame"] = {
  history: "Historique",
  areas: {
    products: "Mes produits",
    billing: "Facturation",
    support: "Assistance",
    account: "Compte",
  },
  terms: "Conditions générales",
  mailsIn: (language) => `E-mails et documents : ${language}`,
  switchAccount: "Changer de compte",
  privacy: "Politique de confidentialité",
  accept: <A>(terms: A, privacy: A | null): ReadonlyArray<A | string> =>
    privacy === null ? ["Accepter les ", terms] : ["Accepter les ", terms, " et la ", privacy],
  privacyChoices: "Choix de confidentialité",
  closedToOthers: "Fermé aux clients, ouvert à l’équipe",
  cannotOrder: (account) => `Aucune autorisation de commander pour le compte ${account}`,
  closeIssue: (issue: string): string => `Fermer l’avis : ${issue}`,
  unverified: "Adresse e-mail non confirmée",
  sendAgain: "Renvoyer le lien",
  sent: "Lien envoyé",
  /** What stands above every page while staff see the account as its customer does. */
  errand: {
    title: "Accès de l’équipe",
    readOnly: "Lecture seule",
    mayChange: "Avec modifications",
    left: (time: string) => `encore ${time}`,
    allow: "Autoriser les modifications",
    end: "Terminer",
  },
};
