/** What happens on the days around one of them, as a table: each step with its day, its mail, what it was, and its switch. */
import { Array, Equal, Order } from "effect";
import type { Component, View } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { GetPlace } from "#components/Address";
import type * as Fields from "#components/Fields";
import type * as Form from "#components/Form";
import { Table } from "#components/Table";
import type { Wording, Words } from "#components/Words";
import type { SettingsForm } from "#domain/Settings";
import type { RuleName } from "#domain/SettingsVersions";
import type { SiteView } from "#domain/Site";
import type { TemplateName } from "#domain/Templates";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { StaffRoute } from "../../routes.ts";
import { ValueLines } from "../../Values.ts";
import { valueIn } from "./RuleValues.ts";
import { filled, type Values } from "./SectionForm.ts";

type Side = "after" | "before";

/** Something that stands in a row, a field or a value. */
type Part = Form.Drawn<never> | View.Content<never, Component.Shared.Of<typeof Words> | GetPlace> | null;

export interface DayStep {
  readonly key: string;
  readonly name: string;
  readonly about?: string | undefined;
  /** For whom it is not done. */
  readonly except?: Part;
  readonly mail: TemplateName | null;
  /** How many days after the one in the middle, or fewer than none before it, by which the steps are in order. */
  readonly place: number;
  readonly day: Part;
  /** What it was, if it is something else now. */
  readonly before: Part;
  /** Its switch, or what takes it away. A step without either is always done. */
  readonly isOn: Part;
}

/** The parts of such steps that are filled in. */
export const stepFields = (
  h: Html.H<never>,
  words: Wording,
  texts: StaffTexts,
  fields: Fields.Fields<never, Values>,
  { currencies, published }: { readonly currencies: SiteView["currencies"]; readonly published: SettingsForm },
) => {
  const own = texts.setup.settings.flow;
  const { count } = words.format;
  const { cell } = fields;
  const valueOf = valueIn(words, texts, { currencies, departments: [] });
  const before = filled(published);
  const undo = (next: Values) => fields.changes(words.messages.common.undo, next);
  return {
    undo,
    dayField: (day: Form.Cell<number, Values>, side: Side, label: string, refused?: string) =>
      h.div.class("cell-field").children(
        fields.integer(day, {
          label,
          refused,
          unit: (side === "before" ? own.daysBefore : own.daysAfter)(count(day.value)),
        }),
      ),
    /** What a rule was, where it is something else now. */
    once: (rule: RuleName) =>
      Equal.equals(cell(rule).value, before[rule])
        ? null
        : h.div
            .class("row")
            .children(ValueLines(h, rule, valueOf(rule, published)), undo(cell(rule).set(before[rule]))),
  };
};

export const DaySteps = (
  h: Html.H<never>,
  words: Wording,
  { permissions, setup, templates }: StaffTexts,
  /** What the days are counted from, as the heading above them says it. */
  from: string,
  steps: ReadonlyArray<DayStep>,
) => {
  const own = setup.settings.flow;
  const rows: ReadonlyArray<DayStep> = Array.sortWith(steps, ({ place }) => place, Order.Number);
  return Table(h, words, {
    rows,
    empty: { add: null },
    key: ({ key }) => key,
    columns: [
      {
        name: own.action,
        cell: ({ about, except = null, name }) =>
          h.div.children(
            name,
            about !== undefined && h.p.class("faint").children(about),
            except !== null && h.p.class("small").children(except),
          ),
      },
      { name: from, cell: ({ day }) => day },
      {
        name: own.mail,
        cell: ({ mail }) =>
          mail !== null &&
          h.a.attr("href", StaffRoute.MailTemplate.href({ params: { message: mail } })).children(templates.title[mail]),
      },
      { name: permissions.before, cell: ({ before }) => before },
      { name: setup.isOn, cell: ({ isOn }) => isOn ?? h.span.class("short").children(own.always) },
    ],
  });
};
