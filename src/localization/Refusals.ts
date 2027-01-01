/** Why something was not done, in the words of a language. */
import { DateTime, Match, Option } from "effect";

import { type Denial, passwordPolicy, type Refused } from "#domain/Errors";
import { unusableAddress } from "#domain/Manual";
import type { CountryCode } from "#domain/Text";
import { Halt, Trouble } from "#domain/Trouble";
import { inWords } from "#domain/Unanswered";

import type { Format } from "./Format.ts";
import type { Messages } from "./Messages.ts";

/** What kept another system from its answer: in the words of the reader where wsctl found it, and otherwise in its own. */
export const answerText = ({ denial }: Pick<Messages, "denial">, detail: string): string =>
  Option.getOrElse(inWords(denial.unanswered, detail), () => detail);

/** With what another system said, if it was the one that refused. */
export const refusalText = (
  { detail, rule, system }: Pick<Refused, "detail" | "rule" | "system">,
  { denial, rule: rules }: Pick<Messages, "denial" | "rule">,
): string => {
  const named: Readonly<Record<string, (system: string) => string>> = denial.elsewhere;
  const says = system === undefined ? rules[rule] : (named[rule]?.(system) ?? rules[rule]);
  return detail === undefined ? says : `${says} (${answerText({ denial }, detail)})`;
};

/** Why something that wsctl does by itself has not worked, below each other what a rule and another system say. */
export const troubleText = (
  trouble: Trouble,
  { denial, mail, rule: rules }: Pick<Messages, "denial" | "mail" | "rule">,
): string =>
  Trouble.match(trouble, {
    Rule: ({ detail, rule }) => (detail === null ? rules[rule] : `${rules[rule]}\n${answerText({ denial }, detail)}`),
    Elsewhere: ({ detail }) => answerText({ denial }, detail),
    Fault: () => mail.fault,
  });

/** Why a campaign rests or did not begin. */
export const haltText = (
  halt: Halt,
  { format, messages }: { readonly format: Format; readonly messages: Pick<Messages, "denial" | "mail" | "rule"> },
): string =>
  Halt.match(halt, {
    Failures: ({ detail, failed, of }) =>
      `${messages.mail.undelivered(format.number(failed), format.number(of))}\n${answerText(messages, detail)}`,
    Trouble: ({ trouble }) => troubleText(trouble, messages),
  });

interface Wording {
  readonly messages: Pick<Messages, "denial" | "rule">;
  readonly format: Pick<Format, "count" | "country" | "time">;
}

/** Why the company cannot be in a country. */
export const companyCountryText = (
  country: CountryCode,
  { format, messages }: { readonly format: Pick<Format, "country">; readonly messages: Pick<Messages, "denial"> },
): string => messages.denial.companyCountry(format.country(country), unusableAddress);

/** The first full minute that is not before a moment, as clocks show no seconds. */
const minuteOf = (moment: DateTime.Utc) => DateTime.startOf(DateTime.add(moment, { milliseconds: 59_999 }), "minute");

export const denialText = (denial: Denial, { format, messages }: Wording): string => {
  const { denial: texts } = messages;
  return Match.valueTags(denial, {
    Refused: ({ country, triesLeft, ...refused }) => {
      const text =
        country === undefined ? refusalText(refused, messages) : companyCountryText(country, { format, messages });
      return triesLeft === undefined ? text : texts.triesLeft(text, format.count(triesLeft));
    },
    Reused: () => texts.reused,
    Outdated: () => texts.outdated,
    NotFound: () => texts.missing,
    Unauthorized: ({ why }) => texts.unauthorized[why],
    // The browser has solved the puzzle by itself, unless that failed or somebody closed the one of a service.
    Unproven: () => texts.unproven,
    // Somebody closed the dialog that asked for it.
    Unconfirmed: () => texts.unconfirmed,
    Forbidden: ({ why }) => texts.forbidden[why],
    TooMany: ({ policy, until }) =>
      (policy === passwordPolicy ? texts.locked : texts.tooMany)(format.time(minuteOf(until))),
  });
};
