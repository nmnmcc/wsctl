/** What is set at each of the places where something is set up, by which people look for them as well. */
import { Array, pipe, Struct } from "effect";

import { finding } from "#components/Directory";
import type { Wording } from "#components/Words";
import { Channel } from "#domain/Hooks";
import { sectionOf } from "#domain/Settings";
import { RuleName } from "#domain/SettingsVersions";
import { ProviderKind } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import type { Place } from "./Navigation.ts";

interface Reads {
  readonly texts: StaffTexts;
  readonly words: Wording;
}

export type Contents = (reads: Reads, place: Place) => ReadonlyArray<string>;

/** What is set at a place that is no rule. */
export const othersAt: Contents = ({ texts, words }, { name }) => {
  switch (name) {
    // The switch for all mails is there, too, but in no form.
    case "mails":
      return [texts.setup.sending.label];
    case "hook":
      return Array.map(Channel.literals, (channel) => texts.hooks.channels[channel]);
    case "signIn":
      return Array.map(ProviderKind.literals, (kind) => words.messages.vocabulary.providerKind[kind]);
    default:
      return [];
  }
};

const rulesAt: Contents = ({ texts: { settings } }, { rules }) =>
  pipe(
    Struct.keys(sectionOf),
    Array.filter((rule) => sectionOf[rule] === rules),
    Array.map((rule) => settings.setting[rule].label),
  );

/** All that is set at a place. */
export const contentsAt: Contents = (reads, place) => [...othersAt(reads, place), ...rulesAt(reads, place)];

/** The rules whose name has every word of a text. */
export const rulesNamed = (texts: StaffTexts, text: string): ReadonlyArray<RuleName> =>
  Array.filter(RuleName.literals, (rule) => finding(text)(texts.settings.setting[rule].label));
