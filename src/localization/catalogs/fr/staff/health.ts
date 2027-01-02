import { type Count, pluralOf } from "../../../Plural.ts";
import type { StaffTexts } from "../../en/staff/index.ts";
import { de } from "../elision.ts";

const plural = pluralOf("fr");

export const health: StaffTexts["health"] = {
  health: {
    well: "Tout est en ordre",
    fine: "En ordre",
    problems: (count) =>
      plural(count, {
        one: `${count.text} problème`,
        many: `${count.text} de problèmes`,
        other: `${count.text} problèmes`,
      }),
    check: {
      WorkPaused: "Travail en arrière-plan",
      RestoreFailed: "Tests de restauration (base de données et fichiers)",
      BackupDirectoryClosed: "Répertoire des sauvegardes",
      SecretsLost: "Clé des secrets enregistrés",
      KeyReplaced: "Ancienne clé des secrets enregistrés",
      ServerSilent: "Serveurs",
      DailyWorkLate: "Tâches quotidiennes",
      JobsWaiting: "Délai d’attente des tâches",
      MailsOnlyLogged: "Serveur de messagerie",
      MailsNotSent: "Envoi des e-mails",
      MailsReturned: "Remise des e-mails",
      WorkFailed: "Achèvement des tâches",
      SystemSilent: "Systèmes connectés",
      UseUnknown: "Consommation des services",
      FilesUnavailable: "Fichiers à télécharger",
      HookFailing: "Notifications",
      KeyEnding: "Clés d’API",
      SecretEnding: "Identifiants des connexions",
      TestMode: "Prestataires de paiement et bureaux d’enregistrement",
      BackupLate: "Sauvegardes",
      StorageClosed: "Stockage des fichiers",
      ScannerSilent: "Antivirus",
      VariableUnknown: "Variables d’environnement",
      DiskFull: "Espace disque",
      MailServerClosed: "Accès au serveur de messagerie",
      SenderUnproven: "SPF, DKIM et DMARC",
      SenderDoubted: "Résultats des e-mails de test",
      TrialLost: "Arrivée des e-mails de test",
      FundsShort: "Solde chez les registrars",
      ProxyUnknown: "Serveur web devant wsctl",
      ClocksApart: "Horloges",
      OneStepOnly: "Connexion en deux étapes avec accès complet",
      TaskHeldBack: "Limites des tâches quotidiennes",
    },
    KeyReplaced: (what: string) =>
      `Encore chiffrés avec l’ancienne clé de WSCTL_SECRET_KEY : ${what}. Passer à la nouvelle avec wsctl reseal`,
    SecretsLost: {
      text: (what: string) =>
        `Illisibles, car la clé manque dans WSCTL_SECRET_KEY : ${what}. Remettre la clé ou les saisir de nouveau`,
      connections: (count: Count) =>
        plural(count, {
          one: `${count.text} connexion`,
          many: `${count.text} de connexions`,
          other: `${count.text} connexions`,
        }),
      services: (count: Count) =>
        plural(count, {
          one: `${count.text} mot de passe de service`,
          many: `${count.text} de mots de passe de services`,
          other: `${count.text} mots de passe de services`,
        }),
      people: (count: Count) =>
        plural(count, {
          one: `${count.text} authentificateur ou PIN`,
          many: `${count.text} d’authentificateurs et de PIN`,
          other: `${count.text} authentificateurs et PIN`,
        }),
      others: (count: Count) =>
        plural(count, {
          one: `${count.text} autre secret`,
          many: `${count.text} d’autres secrets`,
          other: `${count.text} autres secrets`,
        }),
    },
    ServerSilent: (name: string, checks: string, moment: string) =>
      `Serveur « ${name} » indisponible depuis le ${moment} : ${checks}`,
    DailyWorkLate: {
      never: "Tâches quotidiennes jamais effectuées ; ni factures, ni rappels, ni suspensions d’ici là",
      since: (moment: string) =>
        `Tâches quotidiennes effectuées pour la dernière fois le ${moment} ; ni factures, ni rappels, ni suspensions depuis`,
    },
    JobsWaiting: (jobs: Count, moment: string) =>
      plural(jobs, {
        one: `${jobs.text} tâche en attente depuis le ${moment}`,
        many: `${jobs.text} tâches en attente, la plus ancienne depuis le ${moment}`,
        other: `${jobs.text} tâches en attente, la plus ancienne depuis le ${moment}`,
      }),
    MailsOnlyLogged: "Aucun serveur de messagerie ; e-mails uniquement dans le journal du programme",
    MailsNotSent: (mails: Count) =>
      plural(mails, {
        one: `${mails.text} e-mail des 7 derniers jours non envoyé`,
        many: `${mails.text} e-mails des 7 derniers jours non envoyés`,
        other: `${mails.text} e-mails des 7 derniers jours non envoyés`,
      }),
    MailsReturned: (mails: Count) =>
      plural(mails, {
        one: `${mails.text} e-mail des 7 derniers jours retourné`,
        many: `${mails.text} e-mails des 7 derniers jours retournés`,
        other: `${mails.text} e-mails des 7 derniers jours retournés`,
      }),
    WorkFailed: (jobs: Count) =>
      plural(jobs, {
        one: `${jobs.text} tâche en échec`,
        many: `${jobs.text} tâches en échec`,
        other: `${jobs.text} tâches en échec`,
      }),
    SystemSilent: (name: string, calls: Count) =>
      plural(calls, {
        one: `${name} ne répond pas ; ${calls.text} appel en échec en un jour`,
        many: `${name} ne répond pas ; ${calls.text} appels en échec en un jour`,
        other: `${name} ne répond pas ; ${calls.text} appels en échec en un jour`,
      }),
    UseUnknown: (services: Count) =>
      plural(services, {
        one: `Consommation de ${services.text} service inconnue depuis deux jours, non facturée tant que son serveur ne la communique pas`,
        many: `Consommation de ${services.text} services inconnue depuis deux jours, non facturée tant que leurs serveurs ne la communiquent pas`,
        other: `Consommation de ${services.text} services inconnue depuis deux jours, non facturée tant que leurs serveurs ne la communiquent pas`,
      }),
    FilesUnavailable: (files: Count) =>
      plural(files, {
        one: `${files.text} fichier impossible à télécharger`,
        many: `${files.text} de fichiers impossibles à télécharger`,
        other: `${files.text} fichiers impossibles à télécharger`,
      }),
    HookFailing: (name: string, moment: string) => `Notification « ${name} » non remise depuis le ${moment}`,
    KeyEnding: {
      soon: (name: string, owner: string, moment: string) =>
        `Clé d’API « ${name} » ${de(owner)} : expiration le ${moment}`,
      over: (name: string, owner: string, moment: string) => `Clé d’API « ${name} » ${de(owner)} expirée le ${moment}`,
    },
    SecretEnding: {
      soon: (name: string, day: string) => `Identifiants ${de(name)} : expiration le ${day}`,
      over: (name: string, day: string) => `Identifiants ${de(name)} expirés le ${day}`,
    },
    TestMode: (name: string) => `${name} en mode test`,
    BackupLate: {
      none: "Aucune sauvegarde configurée ; toutes les factures et tous les clients sont sur un seul disque",
      never: "Aucune sauvegarde, alors qu’une est attendue",
      since: (moment: string) => `Dernière sauvegarde le ${moment} ; la suivante est en retard`,
    },
    TaskHeldBack: (task: string, count: string, limit: string) =>
      `${task} : ${count} éléments, limite ${limit} ; en attente de validation`,
    OneStepOnly: (admins: Count) =>
      plural(admins, {
        one: `${admins.text} compte d’administration avec accès complet protégé par le seul mot de passe`,
        many: `${admins.text} comptes d’administration avec accès complet protégés par le seul mot de passe`,
        other: `${admins.text} comptes d’administration avec accès complet protégés par le seul mot de passe`,
      }),
    StorageClosed: {
      here: (detail: string) => `Impossible d’enregistrer des fichiers sur ce serveur (${detail})`,
      at: (store: string, detail: string) => `Impossible d’enregistrer des fichiers dans « ${store} » (${detail})`,
    },
    ScannerSilent: (detail: string) => `Antivirus sans réponse ; fichiers envoyés en attente d’analyse (${detail})`,
    VariableUnknown: (names: string) => `Inconnues de wsctl et sans effet : ${names}`,
    DiskFull: (free: string, size: string) =>
      `Seulement ${free} libres sur ${size} sur le disque des fichiers de wsctl`,
    BackupDirectoryClosed: (detail: string) => `Rien ne peut être écrit dans le répertoire des sauvegardes (${detail})`,
    MailServerClosed: (server: string, detail: string) => `Pas d’accès au serveur de messagerie ${server} (${detail})`,
    SenderUnproven: (domain: string, records: string) => `Aucun enregistrement ${records} dans le DNS ${de(domain)}`,
    SenderDoubted: (domain: string, proofs: string) =>
      `Échec de ${proofs} pour le dernier e-mail de test ${de(domain)}`,
    TrialLost: (domain: string, recipient: string, sent: string) =>
      `E-mail de test ${de(domain)} absent de la boîte de réception ${de(recipient)}, envoyé le ${sent}`,
    FundsShort: (registrar: string) =>
      `Solde chez ${registrar} insuffisant pour les renouvellements des 30 prochains jours`,
    ProxyUnknown: "Serveur web devant wsctl absent de WSCTL_TRUSTED_PROXIES ; tous les visiteurs ont la même adresse",
    ClocksApart: (seconds: Count) =>
      plural(seconds, {
        one: `Écart de ${seconds.text} seconde entre les horloges de wsctl et de sa base de données`,
        many: `Écart de ${seconds.text} secondes entre les horloges de wsctl et de sa base de données`,
        other: `Écart de ${seconds.text} secondes entre les horloges de wsctl et de sa base de données`,
      }),
    WorkPaused: (moment: string) =>
      `Suspendu depuis la restauration de la sauvegarde du ${moment} ; aucun e-mail, prélèvement ni changement sur les serveurs avant la reprise`,
    resume: "Reprendre le travail",
    resumeConsequence:
      "Les tâches en attente commencent aussitôt ; des e-mails antérieurs à la sauvegarde peuvent partir une seconde fois",
    resumed: "Travail repris",
    RestoreFailed: {
      trouble: (moment: string, why: string) => `Sauvegarde du ${moment} non restaurée lors de son test (${why})`,
      lost: (files: Count, moment: string) =>
        plural(files, {
          one: `${files.text} fichier manquant dans la sauvegarde du ${moment}`,
          many: `${files.text} de fichiers manquants dans la sauvegarde du ${moment}`,
          other: `${files.text} fichiers manquants dans la sauvegarde du ${moment}`,
        }),
    },
    copy: "Copier en JSON",
    download: "Télécharger (JSON)",
    checkAgain: "Vérifier à nouveau",
    checked: "Tous les systèmes vérifiés",
    systems: "Systèmes connectés",
    part: "Composant",
    unasked: "Pas encore vérifié",
    day: "Dernières 24 heures",
    steady: "Toutes les vérifications ont abouti ces dernières 24 heures",
    silent: (slots: Count) =>
      plural(slots, {
        one: `Aucune réponse pendant ${slots.text} demi-heure des dernières 24 heures`,
        many: `Aucune réponse pendant ${slots.text} de demi-heures des dernières 24 heures`,
        other: `Aucune réponse pendant ${slots.text} demi-heures des dernières 24 heures`,
      }),
    response: "Temps de réponse",
    checkedAt: "Dernière vérification",
    at: (server: string, part: string) => `${server} : ${part}`,
    wrong: "Problème",
    value: "Valeur",
    lastTime: "Dernière fois",
    waiting: (jobs: Count) =>
      plural(jobs, {
        one: `${jobs.text} en attente`,
        many: `${jobs.text} en attente`,
        other: `${jobs.text} en attente`,
      }),
    sized: (value: string, detail: string) => `${value}, ${detail}`,
    vitals: "Cette installation",
    engine: "Environnement d’exécution",
    commit: "Commit",
    disk: "Espace disque libre",
    ofDisk: (free: string, size: string) => `${free} sur ${size}`,
    dailyWork: "Dernières tâches quotidiennes",
    noDailyWork: "Jamais",
    database: "Taille de la base de données",
    allFiles: "Fichiers",
    files: (files: Count, size: string) =>
      plural(files, {
        one: `${files.text} fichier, ${size}`,
        many: `${files.text} fichiers, ${size}`,
        other: `${files.text} fichiers, ${size}`,
      }),
    jobs: "Tâches en attente",
    lastBackup: "Dernière sauvegarde",
    noBackup: "Aucune terminée pour l’instant",
    backupKey: "Clé privée des sauvegardes confirmée",
    planBackups: "Configurer les sauvegardes",
    lastUpdate: "Dernière mise à jour",
    fromTo: (from: string | null, to: string) => (from === null ? `les extensions de ${to}` : `de ${from} à ${to}`),
    backupBefore: "Sauvegarde avant la dernière mise à jour",
  },
  first: {
    all: "Toutes les étapes",
    required: "Obligatoire",
    done: "Configuré",
    later: "Facultatif",
    open: "Non configuré",
    item: "Élément",
    now: "Valeur actuelle",
    changed: "Modifié",
    ofAll: (done, all) => `${done} / ${all}`,
    on: "Activé",
    off: "Désactivé",
    store: "Boutique",
    stores: { open: "Ouverte", closed: "Fermée", unopened: "Pas encore ouverte" },
    openStore: "Ouvrir la boutique",
    opened: "Boutique ouverte",
    importing: "Importer les comptes des serveurs",
    moving: "Migrer depuis un autre système",
    version: "Version",
    company: {
      details: "Coordonnées",
      taxes: "Taxes",
      rate: "Taux normal",
      vat: "Appliquer la TVA",
      ours: "Taux de l’entreprise",
      logo: "Logo",
      file: "Fichier",
    },
    mail: { sending: "Envoi", connection: "Connexion", dns: "DNS" },
    payment: { kind: "Type", automatic: "Paiement automatique", charges: "Possible", never: "Non", on: "Utiliser" },
    product: {
      about: "Produit",
      cycle: "Période de facturation",
      addCycle: "Ajouter une période",
      setup: "Mise en service",
    },
    test: "Mode test",
    /** What of a step is not there yet. */
    lacks: (what) => `Il manque : ${what}`,
    missing: { unionTaxes: "autres pays de l’UE", serverAnswer: "connexion", extensionPrice: "prix" },
    left: (steps: Count) =>
      plural(steps, {
        one: `${steps.text} étape requise en attente`,
        many: `${steps.text} étapes requises en attente`,
        other: `${steps.text} étapes requises en attente`,
      }),
    go: "Afficher les premières étapes",
    step: {
      company: "Entreprise",
      security: "Connexion en deux étapes",
      mail: "E-mails",
      currencies: "Devises",
      payment: "Moyens de paiement",
      server: "Serveurs",
      product: "Produits",
      registrar: "Bureaux d’enregistrement",
      extensions: "Extensions de domaine",
      backups: "Sauvegardes",
      colleagues: "Équipe",
    },
  },
};
