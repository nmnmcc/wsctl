/** The mails that went out, as lists and one by one. The pages of a customer show theirs in the same way. */
import { String } from "effect";
import type { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import type { IconName } from "#components/Icon";
import { BareNotice, type Mood, Status } from "#components/Show";
import type { Wording } from "#components/Words";
import { type MailState, mailStateOf, type StaffMailEntry, type StaffMailView } from "#domain/MailLog";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { answerText } from "#localization/Refusals";

import { StaffRoute } from "../../routes.ts";

interface Reads {
  readonly words: Wording;
  readonly texts: StaffTexts;
}

export const moods: Readonly<Record<MailState, Mood>> = {
  sent: "good",
  returned: "bad",
  failed: "bad",
  withheld: "quiet",
};
const icons: Readonly<Record<MailState, IconName>> = {
  sent: "check",
  returned: "undo",
  failed: "warning",
  withheld: "suspend",
};

/** Whether a mail has gone out. */
export const MailBadge = <M>(
  h: Html.H<M>,
  { logs }: Pick<StaffTexts, "logs">,
  mail: Pick<StaffMailEntry, "error" | "returned" | "sentAt">,
) => {
  const state = mailStateOf(mail);
  return Status(h, moods[state], logs.mails.states[state]);
};

/** The line of a mail in a list. What went well needs no word. */
export const mailLine = ({ logs }: StaffTexts, mail: StaffMailEntry) => {
  const state = mailStateOf(mail);
  return {
    id: mail.id,
    title: mail.subject,
    about: [mail.recipient, state === "sent" ? "" : logs.mails.states[state]],
    createdAt: mail.createdAt,
    icon: icons[state],
    isBad: moods[state] === "bad",
  };
};

/** What stands against a mail that nobody has got. */
export const MailTrouble = <M>(h: Html.H<M>, { texts, words }: Reads, mail: StaffMailView) => {
  const { mails: own } = texts.logs;
  const state = mailStateOf(mail);
  return (
    state !== "sent" &&
    BareNotice(h, moods[state] === "bad" ? "bad" : "info")
      .class("stack")
      .children(
        state === "withheld" && h.p(own.withheld),
        mail.error !== null && h.p(h.code(answerText(words.messages, mail.error))),
        mail.returned !== null && h.p(h.code(mail.returned)),
        state !== "returned" &&
          h.div(
            state === "failed"
              ? LinkButton(h, { label: texts.titles.Failure, look: "text", href: StaffRoute.Health.href() })
              : LinkButton(h, {
                  label: own.rules,
                  look: "text",
                  href: StaffRoute.Settings.href({ params: { section: "mails" } }),
                }),
          ),
      )
  );
};

/** What a mail says. */
export const MailText = <M>(h: Html.H<M>, { body, language }: Pick<StaffMailView, "body" | "language">) =>
  h.div.class("card written").attr("lang", language).children(body);

/** A mail without its style sheet, which no page lets in. It only says what is different at night. */
const byDay = String.replace(/<style>.*?<\/style>/s, "");

/** A mail as programs show it that know HTML. Nothing in it can do anything, or ask for anything. */
export const MailHtml = <M>(h: Html.H<M>, title: string, html: string) =>
  h.iframe.class("mail-sample").attrs({ srcdoc: byDay(html), sandbox: "", title });
