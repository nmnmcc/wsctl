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
    title: "Services tiers",
    provider: "Fournisseur",
    data: "Données",
    learnt: {
      visits: "Cookies et pages consultées",
      orders: "Commandes payées, sans nom",
      person: "Nom et adresse e-mail",
    },
    allow: "Autoriser",
    decline: "Refuser",
  },
  siteClosing: {
    title: "Maintenance",
    unopened: "Pas encore ouvert",
    start: "Début",
    end: "Fin",
    planned: (when) => `Maintenance : ${when}`,
    from: (moment) => `Maintenance à partir du ${moment}`,
  },
  common,
  credit,
  denial,
  device,
  document,
  entrance,
  invoice,
  license: {
    title: "Licence",
    key: "Clé de licence",
    place: "Emplacement",
    unused: "Pas encore utilisée",
    anywhere: "N’importe où",
    since: "Depuis",
    checkedAt: "Dernière vérification",
    movesLeft: "Libérations restantes cette année",
    release: "Libérer",
    released: "Licence libérée",
    releaseQuestion: "Libérer la licence",
    releaseConsequence: "Elle appartient ensuite au prochain emplacement où le logiciel la vérifie",
    mark: { domain: "Nom de domaine", address: "Adresse IP", directory: "Dossier" },
  },
  machine: {
    title: "Machine",
    on: "Allumé",
    off: "Éteint",
    processors: "Processeurs",
    memory: "Mémoire",
    disk: "Disque",
    system: "Système",
    reinstallQuestion: (name) => `Réinstaller ${name}`,
    reinstallConsequence: "Efface toutes les données des disques ; l’adresse est conservée",
    sshKey: "Clé SSH",
    network: "Réseau",
    allowed: "Autorisées",
    blocked: "Bloquées",
    nothingToChoose: "Aucun choix disponible",
  },
  metering,
  network: {
    availability: "Disponibilité sur 90 jours",
    fine: "Aucune panne",
    on: (state, days) => `${state} : ${days}`,
  },
  objection,
  records,
  registry,
  rights: {
    role: "Rôle",
    permissions: "Droits",
    scope: "Périmètre",
    whole: "Tout",
    until: "Accès jusqu’au",
    untilDay: (day) => `jusqu’au ${day}`,
    needsSecondStep: "Connexion en deux étapes obligatoire",
    twoStep: "Connexion en deux étapes",
    on: "Oui",
    off: "Non",
    owner: "Titulaire",
    inArea: (area, permissions) => `${area} : ${permissions}`,
  },
  rule,
  statement,
  suspension,
  terms: {
    title: "Conditions générales",
    version: (day) => `Version du ${day}`,
    elsewhere: "Sur un autre site",
    accepted: (moment) => `Acceptées le ${moment}`,
  },
  vocabulary,
};
