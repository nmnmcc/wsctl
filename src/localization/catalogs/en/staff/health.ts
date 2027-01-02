import { type Count, pluralOf } from "../../../Plural.ts";

/** Whether wsctl is well, and the first steps of a new installation. */
const plural = pluralOf("en");

export const health = {
  health: {
    well: "Everything OK",
    fine: "OK",
    /** How much there is to look after, beside the title of the page. */
    problems: (count: Count) => plural(count, { one: `${count.text} problem`, other: `${count.text} problems` }),
    check: {
      WorkPaused: "Background work",
      RestoreFailed: "Restore tests (database and files)",
      BackupDirectoryClosed: "Directory for backups",
      SecretsLost: "Key of the stored secrets",
      KeyReplaced: "Old key of the stored secrets",
      ServerSilent: "Servers",
      DailyWorkLate: "Daily work",
      JobsWaiting: "Job queue",
      MailsOnlyLogged: "Mail server",
      MailsNotSent: "Email sending",
      MailsReturned: "Email delivery",
      WorkFailed: "Job completion",
      SystemSilent: "Connected systems",
      UseUnknown: "Service usage",
      FilesUnavailable: "Downloads",
      HookFailing: "Notifications",
      KeyEnding: "API keys",
      SecretEnding: "Connection credentials",
      TestMode: "Payment providers and registrars",
      BackupLate: "Backups",
      StorageClosed: "File storage",
      ScannerSilent: "Virus scanner",
      VariableUnknown: "Environment variables",
      DiskFull: "Disk space",
      MailServerClosed: "Access to the mail server",
      SenderUnproven: "SPF, DKIM and DMARC",
      SenderDoubted: "Results of test emails",
      TrialLost: "Arrival of test emails",
      FundsShort: "Funds at registrars",
      ProxyUnknown: "Web server in front of wsctl",
      ClocksApart: "Clocks",
      OneStepOnly: "Two-step sign-in with full access",
      TaskHeldBack: "Limits of the daily work",
    },
    KeyReplaced: (what: string) =>
      `Still encrypted with the old key in WSCTL_SECRET_KEY: ${what}. Run wsctl reseal to encrypt them with the new one`,
    SecretsLost: {
      text: (what: string) =>
        `Unreadable, as the key is missing in WSCTL_SECRET_KEY: ${what}. Put the key back, or enter them again`,
      connections: (count: Count) =>
        plural(count, { one: `${count.text} connection`, other: `${count.text} connections` }),
      services: (count: Count) =>
        plural(count, { one: `${count.text} password of a service`, other: `${count.text} passwords of services` }),
      people: (count: Count) =>
        plural(count, { one: `${count.text} authenticator or PIN`, other: `${count.text} authenticators and PINs` }),
      others: (count: Count) =>
        plural(count, { one: `${count.text} other secret`, other: `${count.text} other secrets` }),
    },
    ServerSilent: (name: string, checks: string, moment: string) =>
      `Server ${name} not available since ${moment}: ${checks}`,
    DailyWorkLate: {
      never: "Daily work has never run; no invoices, reminders or suspensions until then",
      since: (moment: string) => `Daily work last run on ${moment}; no invoices, reminders or suspensions since`,
    },
    JobsWaiting: (jobs: Count, moment: string) =>
      plural(jobs, {
        one: `${jobs.text} job waiting since ${moment}`,
        other: `${jobs.text} jobs waiting, the oldest since ${moment}`,
      }),
    MailsOnlyLogged: "No mail server; emails are only written to the server log",
    MailsNotSent: (mails: Count) =>
      plural(mails, {
        one: `${mails.text} email not sent in the last 7 days`,
        other: `${mails.text} emails not sent in the last 7 days`,
      }),
    MailsReturned: (mails: Count) =>
      plural(mails, {
        one: `${mails.text} email bounced in the last 7 days`,
        other: `${mails.text} emails bounced in the last 7 days`,
      }),
    WorkFailed: (jobs: Count) => plural(jobs, { one: `${jobs.text} failed job`, other: `${jobs.text} failed jobs` }),
    SystemSilent: (name: string, calls: Count) =>
      plural(calls, {
        one: `No response from ${name}; ${calls.text} failed call within a day`,
        other: `No response from ${name}; ${calls.text} failed calls within a day`,
      }),
    UseUnknown: (services: Count) =>
      plural(services, {
        one: `Usage of ${services.text} service unknown for two days, not invoiced until its server reports it`,
        other: `Usage of ${services.text} services unknown for two days, not invoiced until their servers report it`,
      }),
    FilesUnavailable: (files: Count) =>
      plural(files, {
        one: `${files.text} file not available for download`,
        other: `${files.text} files not available for download`,
      }),
    HookFailing: (name: string, moment: string) => `Notification “${name}” not delivered since ${moment}`,
    KeyEnding: {
      soon: (name: string, owner: string, moment: string) => `API key “${name}” of ${owner} expires on ${moment}`,
      over: (name: string, owner: string, moment: string) => `API key “${name}” of ${owner} expired on ${moment}`,
    },
    SecretEnding: {
      soon: (name: string, day: string) => `Credentials of ${name} expire on ${day}`,
      over: (name: string, day: string) => `Credentials of ${name} expired on ${day}`,
    },
    TestMode: (name: string) => `${name} in test mode`,
    BackupLate: {
      none: "No backup is set up; all invoices and customers are on one disk",
      never: "No backup yet, although one is due",
      since: (moment: string) => `Last backup on ${moment}; the next one is overdue`,
    },
    TaskHeldBack: (task: string, count: string, limit: string) =>
      `${task}: ${count} entries, limit ${limit}; waiting for approval`,
    OneStepOnly: (admins: Count) =>
      plural(admins, {
        one: `${admins.text} administrator with full access signs in with a password alone`,
        other: `${admins.text} administrators with full access sign in with a password alone`,
      }),
    StorageClosed: {
      here: (detail: string) => `Files cannot be stored on this server (${detail})`,
      at: (store: string, detail: string) => `Files cannot be stored in “${store}” (${detail})`,
    },
    ScannerSilent: (detail: string) => `Virus scanner not answering; uploaded files wait for their check (${detail})`,
    VariableUnknown: (names: string) => `Unknown to wsctl and without effect: ${names}`,
    DiskFull: (free: string, size: string) => `Only ${free} of ${size} free on the disk with the files of wsctl`,
    BackupDirectoryClosed: (detail: string) => `Nothing can be written into the directory for backups (${detail})`,
    MailServerClosed: (server: string, detail: string) => `No access to the mail server ${server} (${detail})`,
    SenderUnproven: (domain: string, records: string) => `No record for ${records} in the DNS of ${domain}`,
    SenderDoubted: (domain: string, proofs: string) => `${proofs} not passed by the last test email from ${domain}`,
    TrialLost: (domain: string, recipient: string, sent: string) =>
      `Test email from ${domain} not in the inbox of ${recipient}, sent ${sent}`,
    FundsShort: (registrar: string) => `Balance at ${registrar} too low for the renewals of the next 30 days`,
    ProxyUnknown: "Web server in front of wsctl missing in WSCTL_TRUSTED_PROXIES; all visitors share one address",
    ClocksApart: (seconds: Count) =>
      plural(seconds, {
        one: `Clocks of wsctl and its database ${seconds.text} second apart`,
        other: `Clocks of wsctl and its database ${seconds.text} seconds apart`,
      }),
    WorkPaused: (moment: string) =>
      `Paused since the backup of ${moment} was restored; no emails, charges or changes at servers until work resumes`,
    resume: "Resume work",
    resumeConsequence: "Waiting jobs start immediately; emails from before the backup may go out a second time",
    resumed: "Work resumed",
    RestoreFailed: {
      trouble: (moment: string, why: string) => `Backup of ${moment} not restored in its test (${why})`,
      lost: (files: Count, moment: string) =>
        plural(files, {
          one: `${files.text} file missing in the backup of ${moment}`,
          other: `${files.text} files missing in the backup of ${moment}`,
        }),
    },
    copy: "Copy as JSON",
    download: "Download (JSON)",
    checkAgain: "Check again",
    checked: "All systems checked",
    systems: "Connected systems",
    part: "Component",
    unasked: "Not checked yet",
    day: "Last 24 hours",
    steady: "Every check answered in the last 24 hours",
    silent: (slots: Count) =>
      plural(slots, {
        one: `No response in ${slots.text} half hour of the last 24 hours`,
        other: `No response in ${slots.text} half hours of the last 24 hours`,
      }),
    response: "Response time",
    checkedAt: "Last check",
    at: (server: string, part: string) => `${server}: ${part}`,
    wrong: "Problem",
    value: "Value",
    lastTime: "Last time",
    waiting: (jobs: Count) => plural(jobs, { one: `${jobs.text} waiting`, other: `${jobs.text} waiting` }),
    sized: (value: string, detail: string) => `${value}, ${detail}`,
    vitals: "This installation",
    engine: "Runtime",
    commit: "Commit",
    disk: "Free disk space",
    ofDisk: (free: string, size: string) => `${free} of ${size}`,
    dailyWork: "Last daily work",
    noDailyWork: "Never",
    database: "Size of the database",
    allFiles: "Files",
    files: (files: Count, size: string) =>
      plural(files, { one: `${files.text} file, ${size}`, other: `${files.text} files, ${size}` }),
    jobs: "Waiting jobs",
    lastBackup: "Last backup",
    noBackup: "None finished yet",
    backupKey: "Private key of the backups confirmed",
    planBackups: "Set up backups",
    lastUpdate: "Last update",
    fromTo: (from: string | null, to: string) => (from === null ? `the plugins of ${to}` : `from ${from} to ${to}`),
    backupBefore: "Backup before the last update",
  },
  first: {
    all: "All steps",
    required: "Required",
    done: "Set up",
    later: "Optional",
    open: "Not set up",
    item: "Item",
    now: "Current value",
    changed: "Changed",
    ofAll: (done: string, all: string) => `${done} / ${all}`,
    on: "On",
    off: "Off",
    store: "Store",
    stores: { open: "Open", closed: "Closed", unopened: "Not open" },
    openStore: "Open the store",
    opened: "Store opened",
    importing: "Import server accounts",
    moving: "Move from another system",
    version: "Version",
    company: {
      details: "Details",
      taxes: "Taxes",
      rate: "Usual rate",
      vat: "Charge value added tax",
      /** What private customers in the other states of the European Union pay as well. */
      ours: "Rate of the company",
      logo: "Logo",
      file: "File",
    },
    mail: { sending: "Sending", connection: "Connection", dns: "DNS" },
    payment: { kind: "Type", automatic: "Automatic payment", charges: "Possible", never: "No", on: "Use" },
    product: { about: "Product", cycle: "Billing cycle", addCycle: "Add billing cycle", setup: "Setup" },
    /** Some of it does nothing real. */
    test: "Test mode",
    /** What of a step is not there yet. */
    lacks: (what: string): string => `Missing: ${what}`,
    /** What that can be, beside what is said of the company. */
    missing: { unionTaxes: "other EU countries", serverAnswer: "connection", extensionPrice: "price" },
    left: (steps: Count) =>
      plural(steps, { one: `${steps.text} required step open`, other: `${steps.text} required steps open` }),
    go: "Show first steps",
    step: {
      company: "Company",
      security: "Two-step sign-in",
      mail: "Emails",
      currencies: "Currencies",
      payment: "Payment methods",
      server: "Servers",
      product: "Products",
      registrar: "Registrars",
      extensions: "Domain extensions",
      backups: "Backups",
      colleagues: "Staff",
    },
  },
};
