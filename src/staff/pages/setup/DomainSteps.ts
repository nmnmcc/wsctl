/** What happens around the expiry of a domain that nobody renews: every step with its day. */
import { Array, Struct } from "effect";
import type { Html } from "effect/ui/html";

import type * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import { noNumber } from "#domain/Problem";
import type { SettingsForm } from "#domain/Settings";
import type { SiteView } from "#domain/Site";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { StaffRoute } from "../../routes.ts";
import { type DayStep, DaySteps, stepFields } from "./DaySteps.ts";
import { saying, type Values } from "./SectionForm.ts";

const sides = {
  before: { rule: "domainNoticesBefore", mail: "DomainExpiring" },
  after: { rule: "domainNoticesAfter", mail: "DomainExpired" },
} as const;

export const DomainSteps = (
  h: Html.H<never>,
  words: Wording,
  texts: StaffTexts,
  fields: Fields.Fields<never, Values>,
  /** What they were when the page was opened, so that none moves while its day is typed. */
  known: Values,
  given: { readonly currencies: SiteView["currencies"]; readonly published: SettingsForm },
) => {
  const { domains: own, flow } = texts.setup.settings;
  const { cell } = fields;
  const { dayField, once } = stepFields(h, words, texts, fields, given);
  const said = saying(texts);
  const due = cell("domainsDueBefore");
  const issued = -due.value - cell("invoiceDaysBefore").value.domains;

  const notices = (side: keyof typeof sides): ReadonlyArray<DayStep> => {
    const { mail, rule } = sides[side];
    const all = cell(rule);
    // Those of both sides stand in one list.
    const first = side === "after" ? cell(sides.before.rule).value.length : 0;
    return Array.map(Form.entriesOf(all), (day, index) => {
      const { [index]: days = Number.POSITIVE_INFINITY } = known[rule];
      return {
        key: `${side} ${index}`,
        name: own.notice,
        mail,
        // One that was just added stands last on its side.
        place: side === "before" ? -(Number.isFinite(days) ? days : 0) : days,
        day: dayField(day, side, own.notice),
        before: null,
        isOn: fields.changesBeside(
          "delete",
          own.removeNotice,
          fields.numberOf(first + index),
          Form.removed(all, index),
        ),
      };
    });
  };

  return h.section.class("card stack").children(
    h.div
      .class("row-apart")
      .children(
        h.h2(flow.steps),
        h.div
          .class("row")
          .children(
            ...Array.map(Struct.keys(sides), (side) =>
              fields.changes(own.addNotice[side], Form.added(cell(sides[side].rule), noNumber)),
            ),
          ),
      ),
    DaySteps(h, words, texts, own.from, [
      {
        key: "invoice",
        name: flow.invoice,
        mail: "InvoiceCreated",
        place: -known.domainsDueBefore - known.invoiceDaysBefore.domains,
        // How long before the due date it is issued is among the days of all renewals.
        day: h.a
          .attr("href", StaffRoute.Settings.href({ params: { section: "flow" } }))
          .children(words.format.offset(Number.isFinite(issued) ? issued : 0)),
        before: null,
        isOn: null,
      },
      {
        key: "due",
        name: said("domainsDueBefore").label,
        mail: null,
        place: -known.domainsDueBefore,
        day: dayField(due, "before", said("domainsDueBefore").label),
        before: once("domainsDueBefore"),
        isOn: null,
      },
      ...notices("before"),
      ...notices("after"),
    ]),
  );
};
