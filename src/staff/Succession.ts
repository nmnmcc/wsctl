/**
 * What is removed may be named by tickets, projects, rules and plans. Staff say what those name instead, and see how
 * many there are.
 */
import { Array, Option } from "effect";
import type { Html } from "effect/ui/html";

import { type Effect, Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import type { IconName } from "#components/Icon";
import { Finish, Outcome, Submit } from "#components/Submission";
import type { Wording } from "#components/Words";
import type { DepartmentUses, Uses } from "#domain/Uses";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

interface Reads {
  readonly texts: StaffTexts;
  readonly words: Wording;
}

const counted = (
  { words: { format } }: Reads,
  kinds: ReadonlyArray<readonly [icon: IconName, name: string, count: number]>,
): ReadonlyArray<Effect> =>
  Array.map(
    Array.filter(kinds, ([, , count]) => count > 0),
    ([icon, name, count]) => ({ icon, name, end: format.number(count) }),
  );

const tickets = (reads: Reads, { open, tickets: all }: Uses) => {
  const { support, titles } = reads.texts;
  return counted(reads, [
    ["ticket", open === 0 ? titles.Tickets : support.succession.tickets(reads.words.format.count(open)), all],
  ]);
};

const others = (reads: Reads, { hooks, plans, rules, views }: Uses) => {
  const { support, titles } = reads.texts;
  return counted(reads, [
    ["play", titles.TicketRules, rules],
    ["schedule", support.plans.title, plans],
    ["send", titles.Notifications, hooks],
    ["filter", support.succession.views, views],
  ]);
};

/** What names a status, each kind with its number. */
export const statusEffects = (reads: Reads, uses: Uses): ReadonlyArray<Effect> => [
  ...tickets(reads, uses),
  ...others(reads, uses),
];

/** What names a department. Customers go on writing to its addresses, so who reads that from then on comes early. */
export const departmentEffects = (
  reads: Reads,
  { addresses, fields, settings, staff, ...uses }: DepartmentUses,
  successor: string | undefined,
): ReadonlyArray<Effect> => {
  const { support, titles } = reads.texts;
  return [
    ...tickets(reads, uses),
    ...Array.map(addresses, (name): Effect => ({
      icon: "mail",
      name,
      ...(successor === undefined ? {} : { end: successor }),
    })),
    ...others(reads, uses),
    ...counted(reads, [
      ["edit", titles.CustomFields, fields],
      ["settings", titles.Setup, settings],
      ["team", support.departments.staff, staff],
    ]),
  ];
};

export const Succession = <M>(
  h: Html.H<M>,
  { texts, words }: Reads,
  form: Fields.Parts<{ readonly successor: string }>,
  {
    back,
    effects,
    options,
  }: {
    readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
    /** What names it, which is little to nothing for one that nobody has used, once it is known what takes its place. */
    readonly effects: (successor: string | undefined) => ReadonlyArray<Effect>;
    readonly back: string;
  },
) => {
  const fields = Fields.of(h, words, form);
  const successor = fields.cell("successor");
  const next = Array.findFirst(options, ({ value }) => value === successor.value);
  const found = effects(Option.getOrUndefined(Option.map(next, ({ label }) => label)));
  return fields.form(
    fields.select(successor, { label: texts.support.succession.successor, options }),
    Array.isReadonlyArrayNonEmpty(found) && Effects(h, words, found),
    h.p(texts.support.final),
    Outcome(h, words, form.submission),
    Finish(h, words, back, Submit(h, words.messages.common.remove, form.submission, "bad", Option.isNone(next))),
  );
};
