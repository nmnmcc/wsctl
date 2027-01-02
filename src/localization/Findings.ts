/** What is not well with an installation, in words. The pages of the staff and the command line say the same. */
import { Array } from "effect";

import { Finding, type SecretCount } from "#domain/Health";
import { Trouble } from "#domain/Trouble";

import type { StaffTexts } from "./catalogs/en/staff/index.ts";
import { moduleName, type Naming } from "./Cells.ts";
import type { Format } from "./Format.ts";
import type { Messages } from "./Messages.ts";
import { answerText } from "./Refusals.ts";

/** How much of what is stored in secret it is, by where that is. */
export const secretsText = (
  { health: { health: own } }: Pick<StaffTexts, "health">,
  format: Format,
  secrets: ReadonlyArray<SecretCount>,
) => format.list(Array.map(secrets, ({ count, of }) => own.SecretsLost[of](format.count(count))));

export const findingText = (
  texts: Pick<StaffTexts, "health" | "logs">,
  messages: Pick<Messages, "denial" | "rule" | "vocabulary">,
  format: Format,
  naming: Naming,
) => {
  const own = texts.health.health;
  const { vocabulary } = messages;
  /** In a line, as it stands within a sentence. */
  const whyOf = Trouble.match({
    Rule: ({ detail, rule }) => (detail === null ? messages.rule[rule] : answerText(messages, detail)),
    Elsewhere: ({ detail }) => answerText(messages, detail),
    Fault: () => texts.logs.failures.fault,
  });
  return Finding.match({
    WorkPaused: ({ madeAt }) => own.WorkPaused(format.instant(madeAt)),
    RestoreFailed: ({ lost, madeAt, trouble }) =>
      trouble === null
        ? own.RestoreFailed.lost(format.count(lost), format.instant(madeAt))
        : own.RestoreFailed.trouble(format.instant(madeAt), whyOf(trouble)),
    ServerSilent: ({ checks, name, since }) =>
      own.ServerSilent(
        name,
        format.list(Array.map(checks, (check) => vocabulary.serverPart[check])),
        format.instant(since),
      ),
    SecretsLost: ({ secrets }) => own.SecretsLost.text(secretsText(texts, format, secrets)),
    KeyReplaced: ({ secrets }) => own.KeyReplaced(secretsText(texts, format, secrets)),
    DailyWorkLate: ({ endedAt }) =>
      endedAt === null ? own.DailyWorkLate.never : own.DailyWorkLate.since(format.instant(endedAt)),
    TaskHeldBack: ({ count, limit, task }) =>
      own.TaskHeldBack(vocabulary.scheduledTask[task], format.number(count), format.number(limit)),
    JobsWaiting: ({ jobs, since }) => own.JobsWaiting(format.count(jobs), format.instant(since)),
    ScannerSilent: ({ detail }) => own.ScannerSilent(answerText(messages, detail)),
    StorageClosed: ({ detail, store }) =>
      store === null
        ? own.StorageClosed.here(answerText(messages, detail))
        : own.StorageClosed.at(store, answerText(messages, detail)),
    BackupDirectoryClosed: ({ detail }) => own.BackupDirectoryClosed(answerText(messages, detail)),
    VariableUnknown: ({ names }) => own.VariableUnknown(format.list(names)),
    DiskFull: ({ free, size }) => own.DiskFull(format.fileSize(free), format.fileSize(size)),
    MailsOnlyLogged: () => own.MailsOnlyLogged,
    MailServerClosed: ({ address, detail }) => own.MailServerClosed(address, answerText(messages, detail)),
    MailsNotSent: ({ mails }) => own.MailsNotSent(format.count(mails)),
    MailsReturned: ({ mails }) => own.MailsReturned(format.count(mails)),
    SenderUnproven: ({ domain, lacks }) => own.SenderUnproven(domain, format.list(lacks)),
    SenderDoubted: ({ broken, domain }) => own.SenderDoubted(domain, format.list(broken)),
    TrialLost: ({ domain, recipient, sentAt }) => own.TrialLost(domain, recipient, format.instant(sentAt)),
    WorkFailed: ({ jobs }) => own.WorkFailed(format.count(jobs)),
    SystemSilent: ({ calls, module }) => own.SystemSilent(moduleName(module, naming), format.count(calls)),
    UseUnknown: ({ services }) => own.UseUnknown(format.count(services)),
    FilesUnavailable: ({ files }) => own.FilesUnavailable(format.count(files)),
    HookFailing: ({ name, since }) => own.HookFailing(name, format.instant(since)),
    KeyEnding: ({ expiresAt, hasEnded, name, owner }) =>
      own.KeyEnding[hasEnded ? "over" : "soon"](name, owner, format.instant(expiresAt)),
    SecretEnding: ({ endsOn, hasEnded, name }) =>
      own.SecretEnding[hasEnded ? "over" : "soon"](name, format.day(endsOn)),
    FundsShort: ({ registrar }) => own.FundsShort(moduleName(registrar, naming)),
    ProxyUnknown: () => own.ProxyUnknown,
    ClocksApart: ({ seconds }) => own.ClocksApart(format.count(seconds)),
    TestMode: ({ module }) => own.TestMode(moduleName(module, naming)),
    BackupLate: ({ isPlanned, madeAt }) =>
      !isPlanned
        ? own.BackupLate.none
        : madeAt === null
          ? own.BackupLate.never
          : own.BackupLate.since(format.instant(madeAt)),
    OneStepOnly: ({ admins }) => own.OneStepOnly(format.count(admins)),
  });
};
