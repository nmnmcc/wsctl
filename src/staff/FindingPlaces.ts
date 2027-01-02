/** Where staff do something about what is not well. The command line leads to the same pages. */
import { Connection } from "#domain/Connections";
import { Finding } from "#domain/Health";

import { modulePlace } from "./Links.ts";
import { StaffRoute } from "./routes.ts";

/** The page of a connection. */
const connectionPlace = Connection.match({
  Module: ({ kind, name }) => modulePlace[kind](name),
  Mail: ({ id }) => ({ tag: "MailAccount" as const, href: StaffRoute.MailAccount.href({ params: { id } }) }),
  Hook: ({ id }) => ({ tag: "Hook" as const, href: StaffRoute.Hook.href({ params: { id } }) }),
  SignIn: ({ id }) => ({
    tag: "IdentityProvider" as const,
    href: StaffRoute.IdentityProvider.href({ params: { id } }),
  }),
  Application: ({ id }) => ({ tag: "Application" as const, href: StaffRoute.Application.href({ params: { id } }) }),
});

const senderPlace = { tag: "MailDomains" as const, href: StaffRoute.MailDomains.href() };

/** The page with more about a finding. There is none for what only the machine of wsctl can tell. */
export const placeOf = Finding.match({
  ServerSilent: ({ id }) => ({ tag: "Server" as const, href: StaffRoute.Server.href({ params: { id } }) }),
  DailyWorkLate: () => ({ tag: "DailyWork" as const, href: StaffRoute.DailyWork.href() }),
  TaskHeldBack: ({ task }) => ({ tag: "DailyTask" as const, href: StaffRoute.DailyTask.href({ params: { task } }) }),
  JobsWaiting: () => ({ tag: "Health" as const, href: StaffRoute.Health.href() }),
  StorageClosed: () => ({ tag: "Files" as const, href: StaffRoute.Files.href() }),
  ScannerSilent: () => ({ tag: "Files" as const, href: StaffRoute.Files.href() }),
  VariableUnknown: () => null,
  BackupDirectoryClosed: () => null,
  KeyReplaced: () => null,
  DiskFull: () => ({ tag: "Files" as const, href: StaffRoute.Files.href() }),
  MailsOnlyLogged: () => ({ tag: "Log" as const, href: StaffRoute.Log.href({ search: { kind: "Mail" } }) }),
  MailServerClosed: () => null,
  MailsNotSent: () => ({ tag: "Log" as const, href: StaffRoute.Log.href({ search: { kind: "Mail" } }) }),
  MailsReturned: () => ({
    tag: "Log" as const,
    href: StaffRoute.Log.href({ search: { kind: "Mail", only: "failed" } }),
  }),
  SenderUnproven: () => senderPlace,
  SenderDoubted: () => senderPlace,
  TrialLost: () => senderPlace,
  WorkFailed: () => ({ tag: "Health" as const, href: StaffRoute.Health.href() }),
  SystemSilent: () => ({ tag: "Log" as const, href: StaffRoute.Log.href({ search: { kind: "Call" } }) }),
  UseUnknown: () => ({ tag: "Servers" as const, href: StaffRoute.Servers.href() }),
  SecretsLost: () => ({ tag: "Connections" as const, href: StaffRoute.Connections.href() }),
  FilesUnavailable: () => ({
    tag: "Downloads" as const,
    href: StaffRoute.Downloads.href({ search: { link: "broken" } }),
  }),
  HookFailing: ({ id }) => ({ tag: "Hook" as const, href: StaffRoute.Hook.href({ params: { id } }) }),
  KeyEnding: () => ({ tag: "ApiKeys" as const, href: StaffRoute.ApiKeys.href() }),
  SecretEnding: ({ connection }) => connectionPlace(connection),
  FundsShort: ({ registrar }) => modulePlace.registrar(registrar),
  ProxyUnknown: () => null,
  ClocksApart: () => null,
  TestMode: () => ({ tag: "Connections" as const, href: StaffRoute.Connections.href() }),
  WorkPaused: () => ({ tag: "Health" as const, href: StaffRoute.Health.href() }),
  RestoreFailed: () => ({ tag: "Backups" as const, href: StaffRoute.Backups.href() }),
  BackupLate: ({ isPlanned }) => ({
    tag: "Backups" as const,
    href: StaffRoute.Backups.href({ search: isPlanned ? {} : { do: "settings" } }),
  }),
  OneStepOnly: () => ({ tag: "Admins" as const, href: StaffRoute.Admins.href() }),
});
