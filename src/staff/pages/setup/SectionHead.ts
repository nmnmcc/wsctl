/** The head of a page with rules of the operator, and since when some of them wait in the draft. */
import { Array, Option } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Head } from "#components/Record";
import type { Wording } from "#components/Words";
import { type Section, sectionOf } from "#domain/Settings";
import type { SettingsDraft } from "#domain/SettingsVersions";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

export const SectionHead = <M, Title extends View.Children<M>[number], const More extends View.Children<M> = []>(
  h: Html.H<M>,
  { format }: Wording,
  { setup: { versions } }: StaffTexts,
  {
    changes,
    more,
    section,
    title,
  }: {
    readonly title: Title;
    readonly section: Section;
    /** All that waits, also on other pages. */
    readonly changes: SettingsDraft["changes"];
    readonly more?: More;
  },
) =>
  Head(h, {
    title,
    about: Option.match(
      Array.findFirst(changes, ({ rule }) => sectionOf[rule] === section),
      { onNone: () => null, onSome: ({ changedAt }) => versions.savedAt(format.instant(changedAt)) },
    ),
    actions: more ?? [],
  });
