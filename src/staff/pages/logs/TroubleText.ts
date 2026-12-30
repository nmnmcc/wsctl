/** Why something that wsctl does by itself has not worked. */
import { Option, Record } from "effect";
import type { Html } from "effect/ui/html";

import { Stated } from "#components/Show";
import type { Wording } from "#components/Words";
import type { FailureEntry } from "#domain/Failures";
import type { Task } from "#domain/Job";
import { Trouble } from "#domain/Trouble";
import type { LogWords } from "#localization/ActivityText";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { answerText } from "#localization/Refusals";

type Work = Pick<FailureEntry, "subject" | "task">;

/** What a work was about, which can be nothing at all. Mails are known by what they are for. */
export const objectName = (texts: StaffTexts, { subject, task }: Work): string => {
  const mails: Readonly<Record<string, string>> = texts.templates.title;
  return task === "mail" ? Option.getOrElse(Record.get(mails, subject), () => subject) : subject;
};

/** What wsctl was doing, and about what. */
export const workName = (
  { texts, words }: { readonly texts: StaffTexts; readonly words: Pick<LogWords, "messages"> },
  work: Work,
): string => {
  const name = words.messages.vocabulary.task[work.task];
  const about = objectName(texts, work);
  return about === "" ? name : texts.logs.failures.about(name, about);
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
