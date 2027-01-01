/** The form of a rule for tickets: what it is about, what it does, and a trial with the tickets of the past. */
import { Array, Option, Schema, Struct } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import { Part } from "#components/Record";
import type { TicketRuleId } from "#domain/Ids";
import { TicketConditions } from "#domain/TicketConditions";
import { TicketRuleInput } from "#domain/TicketRules";

import { commands } from "../../Client.ts";
import type { Reader } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Deed, DeedRows, deedsOf, rowsRight } from "./Actions.ts";
import {
  conditionOf,
  ConditionPart,
  ConditionRow,
  departmentIn,
  firstCondition,
  type Offers,
  ofRules,
  rowOf,
  type Told,
} from "./Conditions.ts";
import { RuleTrial } from "./RuleTrial.ts";

export class EditRule extends UiHttpApi.CommandService<EditRule>()("staff/EditRule", {
  ...commands,
  group: "desk",
  endpoint: "editRule",
}) {}

/** A rule as a form holds it: times as one says them, and a row for each thing that it does. */
const RuleValues = Schema.Struct({
  ...TicketRuleInput.fields,
  conditions: Schema.Struct({
    ...TicketConditions.fields,
    of: Schema.Array(ConditionRow).check(Schema.isMaxLength(20)),
  }),
  shown: Schema.Array(Deed),
}).check(...rowsRight);
type Values = typeof RuleValues.Encoded;

/** What a form says at first about a rule that is there, or about a new one. */
export const valuesOf = ({
  conditions: { needs, of },
  does,
  enabled,
  name,
  tells,
}: typeof TicketRuleInput.Encoded) => ({
  name,
  enabled,
  conditions: { needs, of: Array.map(of, rowOf) },
  does,
  tells,
  shown: deedsOf({ does, tells }),
});

const conditionsOf = ({ needs, of }: (typeof RuleValues.Type)["conditions"]): TicketConditions => ({
  needs,
  of: Array.map(of, conditionOf),
});

/** For the forms of a rule: what they hold, and what they send. */
export const ruleInput = RuleValues;
export const ruleOf = ({ conditions, does, enabled, name, tells }: typeof RuleValues.Type): TicketRuleInput => ({
  name,
  enabled,
  conditions: conditionsOf(conditions),
  does,
  tells,
});

/** What can be tried before all of the form is right: a rule needs no name for that, and not even an action. */
const readAttempt = Schema.decodeOption(Schema.Struct(Struct.pick(RuleValues.fields, ["conditions", "does", "tells"])));

/** The fields of a rule, with its trial below them. */
export const ruleFields = <M>(
  h: Html.H<M>,
  told: Told & { readonly visit: Reader & { readonly may: (permission: "support") => boolean } },
  form: Fields.Parts<Values>,
  offered: Offers,
  /** The rule that is changed, unless it is a new one. */
  ruleId: TicketRuleId | null,
) => {
  const { texts, visit, words } = told;
  const own = texts.support.rules;
  const fields = Fields.of(h, words, form);
  const conditions = fields.cell("conditions");
  const before = departmentIn(conditions.value);
  /** The field that a rule sets is one of its only department, unless it moves the tickets elsewhere. */
  const about = (next: Values["conditions"]): Values => {
    const { does, shown, ...rule } = form.whole.value;
    const isSame = does.departmentId !== null || departmentIn(next) === before;
    return {
      ...rule,
      conditions: next,
      does: isSame ? does : { ...does, field: null },
      shown: isSame ? shown : Array.filter(shown, (deed) => deed !== "field"),
    };
  };
  return fields.sheet(
    h.section
      .class("stack")
      .children(
        fields.text(fields.cell("name"), { label: own.name }),
        fields.checkbox(fields.cell("enabled"), { label: own.enabled, isSwitch: true }),
      ),
    ConditionPart(h, told, form, offered, ofRules, { ...conditions, set: about }, firstCondition),
    h.section
      .class("rule-part")
      .children(
        Part(
          h,
          { title: own.does },
          h.div
            .class("unlabelled")
            .children(DeedRows(h, told, form, offered, before, (doing) => ({ ...form.whole.value, ...doing }))),
        ),
      ),
    visit.may("support") &&
      RuleTrial(h, {
        props: {
          ruleId,
          rule: Option.getOrNull(
            Option.map(readAttempt(form.whole.value), (attempt) => ({
              ...attempt,
              conditions: conditionsOf(attempt.conditions),
            })),
          ),
          departments: offered.departments,
        },
      }),
    ruleId === null ? fields.finish(words.messages.common.save, StaffRoute.TicketRules.href()) : fields.save(),
  );
};
