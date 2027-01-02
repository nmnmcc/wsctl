/** The words for an entry of the logs, for the pages and for the file that has the same lines. */
import { type ActivityEntry, type ModuleLogEntry, TimelineEntry } from "#domain/Logs";
import { mailStateOf } from "#domain/MailLog";
import { codeOf } from "#domain/Mistakes";
import { activityText, type LogWords } from "#localization/ActivityText";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";

import { senderNameIn, subjectIn } from "./IncomingParts.ts";
import { deedName, workName } from "./TroubleText.ts";

interface Reads {
  readonly words: LogWords;
  readonly texts: StaffTexts;
}

/** What an entry tells, in a few words. */
export const entryName = ({ texts, words }: Reads) =>
  TimelineEntry.match({
    Activity: ({ activity }) => activityText(words, activity),
    Call: ({ action, module, server }) =>
      texts.logs.failures.about(server?.name ?? moduleName(module, words.naming), deedName(texts, action)),
    Mail: ({ subject }) => subject,
    Incoming: (mail) => subjectIn(texts, mail),
    Failure: (failure) => workName({ texts, words }, failure),
    Mistake: ({ method, path, trace }) => texts.logs.failures.about(codeOf(trace), `${method} ${path}`),
  });

/** How it ended. What somebody did says so itself, as it can be that they were turned away. */
export const outcomeOf = ({ logs }: StaffTexts, entry: TimelineEntry): string | null =>
  TimelineEntry.match(entry, {
    Activity: () => null,
    Mail: (mail) => logs.mails.states[mailStateOf(mail)],
    Incoming: ({ outcome }) => logs.incoming.outcomes[outcome],
    Call: ({ failed }) => (failed ? logs.calls.failed : logs.calls.succeeded),
    Failure: () => logs.calls.failed,
    Mistake: () => logs.calls.failed,
  });

/** Who did something, and with which key if it was a program. */
export const doerOf = (
  { words }: Pick<Reads, "words">,
  { actor, name, program }: Pick<ActivityEntry, "actor" | "name" | "program">,
): string => {
  const doer = name ?? words.messages.vocabulary.actorKind[actor];
  return program === null ? doer : words.messages.byProgram(doer, program);
};

/** Who has begun what something came of. What nobody began is from wsctl itself. */
export const starterOf = (reads: Pick<Reads, "words">, by: ModuleLogEntry["by"]): string =>
  by === null ? reads.words.messages.vocabulary.actorKind.system : doerOf(reads, by);

/** The same of any entry, or who wrote it. What nobody did wsctl has done by itself. */
export const actorOf = (reads: Reads, entry: TimelineEntry): string =>
  entry._tag === "Activity"
    ? doerOf(reads, entry)
    : entry._tag === "Incoming"
      ? senderNameIn(reads.texts, entry)
      : starterOf(reads, entry._tag === "Call" ? entry.by : null);
