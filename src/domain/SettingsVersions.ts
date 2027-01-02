/** The versions of the rules of the operator, and what waits to be in the next one. */
import { Array, Result, Schema, Struct } from "effect";

import { inParts } from "./Page.ts";
import type { Need } from "./Permission.ts";
import { isGuarded, misfits, SafeguardsChange, sectionOf, SettingsChange, SettingsForm } from "./Settings.ts";
import { OptionalLine } from "./Text.ts";
import { VersionInAddress, VersionNumber } from "./Versions.ts";

/** What a rule is called in the API. */
export const RuleName = Schema.Literals(Struct.keys(sectionOf));
export type RuleName = typeof RuleName.Type;

/** Some of all rules, those on which it depends who gets in among them. */
export const RulesChange = SettingsChange.mapFields(Struct.assign(SafeguardsChange.fields));
export type RulesChange = typeof RulesChange.Type;

const saying = {
  /** What the version is about, for whoever looks for it later. */
  note: Schema.optionalKey(OptionalLine),
  /**
   * Whether customers get a mail with the new day who were told in an overdue notice of another day on which their services
   * are suspended. Without it nobody gets one.
   */
  tellsCustomers: Schema.optionalKey(Schema.Boolean),
};

/** Some of the rules as they are to be from now on. */
export const Publication = SettingsChange.mapFields(Struct.assign(saying));
export type Publication = typeof Publication.Type;
/** The same for all rules. */
export const GuardedPublication = RulesChange.mapFields(Struct.assign(saying));
export type GuardedPublication = typeof GuardedPublication.Type;

/** The rules that wsctl can publish by itself. Whoever publishes the others has to say at that moment who they are. */
export const PlannedRule = Schema.Literals(Struct.keys(SettingsChange.fields));
export type PlannedRule = typeof PlannedRule.Type;

/** When some rules of the draft are to hold. */
export const SettingsPlan = Schema.Struct({
  rules: Schema.UniqueArray(PlannedRule).check(Schema.isMinLength(1)),
  /** Without a time they wait until somebody publishes them. */
  at: Schema.NullOr(Schema.DateTimeUtc),
  ...saying,
});
export type SettingsPlan = typeof SettingsPlan.Type;

/** What the administrators want to change and have not published. All of them share it. */
export const SettingsDraft = Schema.Struct({
  /** All rules as they hold now. They come with the others, so that nobody puts the draft of one moment on the rules of another. */
  now: SettingsForm,
  /** The rules that would change, as they would be. */
  rules: RulesChange,
  /** Who wanted each of them so, the latest first. */
  changes: Schema.Array(
    Schema.Struct({
      rule: RuleName,
      /** Without a name it was somebody who is no administrator any more. */
      admin: Schema.NullOr(Schema.String),
      changedAt: Schema.DateTimeUtc,
      /** When it is published by itself, if somebody wanted that. */
      publishAt: Schema.NullOr(Schema.DateTimeUtc),
    }),
  ),
});
export type SettingsDraft = typeof SettingsDraft.Type;

/** Whether whoever publishes a rule is asked again who they are. */
export const isGuardedRule = (rule: RuleName): boolean => isGuarded(sectionOf[rule]);
export const needOfRule = (rule: RuleName): Need => (isGuardedRule(rule) ? "all" : "settings.change");

type Waiting = Pick<SettingsDraft, "now" | "rules"> & {
  readonly changes: ReadonlyArray<Pick<SettingsDraft["changes"][number], "publishAt" | "rule">>;
};

/** What does not fit in a draft, each told at the rule that people would change, if it is in the draft at all. */
export const misfitsIn = ({ changes, now, rules }: Waiting) => {
  const waits = (rule: RuleName) => Array.some(changes, (change) => change.rule === rule);
  return Array.flatMap(misfits({ ...now, ...rules }), ({ reason, rules: among }) =>
    Array.map(waits(among[0]) ? [among[0]] : Array.filter(among, waits), (rule) => ({
      rule,
      reason,
      others: Array.filter(among, (one) => one !== rule),
    })),
  );
};

/**
 * What is published of a draft as long as nobody chooses: all that is right and has no time yet, but nothing for which
 * somebody has to be asked who they are, unless there is nothing else.
 */
export const publishableIn = (draft: Waiting, may: (needed: Need) => boolean): ReadonlyArray<RuleName> => {
  const wrong = misfitsIn(draft);
  const [usual, guarded] = Array.partition(
    Array.filter(
      draft.changes,
      ({ publishAt, rule }) =>
        publishAt === null && may(needOfRule(rule)) && !Array.some(wrong, (misfit) => misfit.rule === rule),
    ),
    ({ rule }) => (isGuardedRule(rule) ? Result.fail(rule) : Result.succeed(rule)),
  );
  return Array.isReadonlyArrayNonEmpty(usual) ? usual : guarded;
};

export const SettingsVersion = Schema.Struct({
  number: VersionNumber,
  note: Schema.String,
  /** What is different from the version before. */
  rules: Schema.Array(RuleName),
  /** Who published it, unless that is no administrator any more or wsctl itself did. */
  admin: Schema.NullOr(Schema.String),
  publishedAt: Schema.DateTimeUtc,
});
export type SettingsVersion = typeof SettingsVersion.Type;

export const SettingsVersionFilter = Schema.Struct({
  ...inParts(VersionInAddress),
});

export const SettingsVersionView = Schema.Struct({
  ...SettingsVersion.fields,
  /** When the next one took its place, or `null` if it holds now. */
  until: Schema.NullOr(Schema.DateTimeUtc),
  /** All rules as they were in it. */
  values: SettingsForm,
  /** What it changed, as it was before that. */
  before: RulesChange,
  /** Whether customers were told that their services are suspended on another day because of it. */
  tellsCustomers: Schema.Boolean,
});
export type SettingsVersionView = typeof SettingsVersionView.Type;
