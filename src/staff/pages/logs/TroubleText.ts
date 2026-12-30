/** Why something that wsctl does by itself has not worked. */
import { Option, Record } from "effect";
import type { Html } from "effect/ui/html";

import { Stated } from "#components/Show";
import type { Wording } from "#components/Words";
import type { FailureEntry } from "#domain/Failures";
import { heardIn, heardWith } from "#domain/Hearing";
import type { Task } from "#domain/Job";
import { Trouble } from "#domain/Trouble";
import type { LogWords } from "#localization/ActivityText";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";
import { answerText } from "#localization/Refusals";

type Work = Pick<FailureEntry, "subject" | "task">;

interface Reads {
  readonly texts: StaffTexts;
  readonly words: Pick<LogWords, "messages" | "naming">;
}

/** What a work was about, which can be nothing at all. Mails are known by what they are for. */
export const objectName = ({ texts, words }: Reads, { subject, task }: Work): string => {
  const mails: Readonly<Record<string, string>> = texts.templates.title;
  if (task === "mail") return Option.getOrElse(Record.get(mails, subject), () => subject);
  if (task !== "hear") return subject;
  return Option.match(heardIn(subject), {
    onNone: () => subject,
    onSome: ({ event, listener }) => `${moduleName(listener, words.naming)} · ${texts.hooks.name[event]}`,
  });
};

/** What another system was asked, in the words of its plugin, or of what a plugin was told. */
export const deedName = (texts: StaffTexts, action: string): string =>
  Option.match(heardWith(action), { onNone: () => action, onSome: (event) => texts.hooks.name[event] });

/** What wsctl was doing, and about what. */
export const workName = (reads: Reads, work: Work): string => {
  const name = reads.words.messages.vocabulary.task[work.task];
  const about = objectName(reads, work);
  return about === "" ? name : reads.texts.logs.failures.about(name, about);
};

export const TroubleText = <M>(
  h: Html.H<M>,
  { texts, words }: { readonly texts: StaffTexts; readonly words: Wording },
  trouble: Trouble,
  task?: Task,
) =>
  Trouble.match(trouble, {
    Rule: ({ detail, rule }) =>
      h.div(
        words.messages.rule[rule],
        detail !== null && h.div.class("written small").children(Stated(h, answerText(words.messages, detail))),
      ),
    Elsewhere: ({ detail }) => h.div.class("written").children(Stated(h, answerText(words.messages, detail))),
    // What arrives from outside is read by a plugin.
    Fault: () => h.div(task === "hear" ? texts.logs.failures.pluginFault : texts.logs.failures.fault),
  });
