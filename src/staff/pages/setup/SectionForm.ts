/** The form for the rules of one section. */
import { Array, Equal, Option, Schema, Struct } from "effect";
import { UiHttpApi } from "effect/ui";

import * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import { misfits, Section, sectionOf, SettingsForm } from "#domain/Settings";
import type { RuleName } from "#domain/SettingsVersions";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands } from "../../Client.ts";

/** Has rules wait in the draft, where they change nothing yet. */
export class DraftSettings extends UiHttpApi.CommandService<DraftSettings>()("staff/DraftSettings", {
  ...commands,
  group: "setup",
  endpoint: "draftSettings",
}) {}
export class DraftSafeguards extends UiHttpApi.CommandService<DraftSafeguards>()("staff/DraftSafeguards", {
  ...commands,
  group: "setup",
  endpoint: "draftSafeguards",
}) {}

export class SaveSettings extends UiHttpApi.CommandService<SaveSettings>()("staff/SaveSettings", {
  ...commands,
  group: "setup",
  endpoint: "saveSettings",
}) {}

export class SaveSafeguards extends UiHttpApi.CommandService<SaveSafeguards>()("staff/SaveSafeguards", {
  ...commands,
  group: "setup",
  endpoint: "saveSafeguards",
}) {}

const keysOf = (section: Section) => Array.filter(Struct.keys(sectionOf), (key) => sectionOf[key] === section);

export const filled = Form.filled(SettingsForm);
export type Values = typeof SettingsForm.Encoded;
/** The rules that a form holds, unless something in it is no value yet. */
export const read = Schema.decodeOption(SettingsForm);

const About = Schema.Struct({ section: Section });
const all = (rules: SettingsForm, { section }: typeof About.Type) => ({
  payload: Struct.pick(rules, keysOf(section)),
});
/**
 * Only what somebody has changed goes into the draft, as colleagues may have changed the rest there meanwhile. Whoever has
 * the rules hold at once has all of them hold that they see.
 */
const changed = (rules: SettingsForm, { section }: typeof About.Type, known: Values) => {
  const written = filled(rules);
  return {
    payload: Struct.pick(
      rules,
      Array.filter(keysOf(section), (key) => !Equal.equals(written[key], known[key])),
    ),
  };
};
/** Nobody sees the draft before it is published, so that it needs no button to get there. */
const drafting = { input: SettingsForm, args: changed, argsOtherwise: all, savesItself: true } as const;
export const SectionForm = Form.about("SectionForm", About, {
  ...drafting,
  command: DraftSettings,
  otherwise: SaveSettings,
});
export const SafeguardsForm = Form.about("SafeguardsForm", About, {
  ...drafting,
  command: DraftSafeguards,
  otherwise: SaveSafeguards,
});
/** What is begun with its rules, which hold at once. */
export const BeginForm = Form.about("BeginForm", About, { input: SettingsForm, command: SaveSettings, args: all });

/** What a rule is called, and in what form it is told. */
export const saying =
  ({ settings }: Pick<StaffTexts, "settings">) =>
  (name: keyof Values) => ({ label: settings.setting[name].label, hint: settings.setting[name].help });

/** Why a rule that a form holds could not be published, as it does not fit another one. */
export const misfitIn = ({ messages }: Pick<Wording, "messages">, values: Values) => {
  const found = Option.match(read(values), { onNone: () => [], onSome: misfits });
  return (name: RuleName): string | undefined =>
    Option.getOrUndefined(
      Option.map(
        Array.findFirst(found, ({ rules }) => rules[0] === name),
        ({ reason }) => messages.rule[reason],
      ),
    );
};
