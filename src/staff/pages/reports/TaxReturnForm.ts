/** How often a tax return is filed, by which day, and for which taxes. */
import { Array, Option, Schema, Struct } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Facts } from "#components/Show";
import { Words } from "#components/Words";
import { TaxReturnId } from "#domain/Ids";
import { noNumber } from "#domain/Problem";
import { dueOn, periodAt, ReturnPeriod, TaxReturnInput, type TaxScope, TaxReturnView } from "#domain/TaxReturns";
import { CountryCode } from "#domain/Text";
import { countries as named } from "#localization/Names";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class AddTaxReturn extends UiHttpApi.CommandService<AddTaxReturn>()("staff/AddTaxReturn", {
  ...commands,
  group: "reports",
  endpoint: "addTaxReturn",
}) {}
class EditTaxReturn extends UiHttpApi.CommandService<EditTaxReturn>()("staff/EditTaxReturn", {
  ...commands,
  group: "reports",
  endpoint: "editTaxReturn",
}) {}

const AddForm = Form.make("AddTaxReturnForm", {
  input: TaxReturnInput,
  command: AddTaxReturn,
  args: (payload) => ({ payload }),
});
const EditForm = Form.about("EditTaxReturnForm", TaxReturnId, {
  input: TaxReturnInput,
  command: EditTaxReturn,
  args: (payload, id) => ({ params: { id }, payload }),
});
const filled = Form.filled(TaxReturnInput);
const readTerm = Schema.decodeUnknownOption(Schema.Struct(Struct.pick(TaxReturnInput.fields, ["dueDay", "dueMonths"])));

const scopes = ["Within", "Outside", "ReverseCharge"] as const satisfies ReadonlyArray<TaxScope["_tag"]>;

const Finished = UiSchema.TaggedEnum({ Finished: {} });

export const TaxReturnForm = Html.component({
  name: "TaxReturnForm",
  props: Schema.Struct({
    /** The return, or null if it is a new one. */
    known: Schema.NullOr(TaxReturnView),
    /** Those that can be chosen. */
    countries: Schema.Array(CountryCode),
    /** The page without the form. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Finished,
  events: Finished,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: { Finished: ($) => $.emit(Finished.Finished()) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { back, countries, known } = h.props;
      const { returns: own } = texts.reports;
      const { format, messages, today } = words;
      /** What was filed would be about other periods or other taxes. */
      const isFixed = known !== null && Array.some(known.periods, ({ filing }) => filing !== null);

      const inputs = (form: Fields.Parts<typeof TaxReturnInput.Encoded>) => {
        const fields = Fields.of(h, words, form);
        const { whole } = form;
        const { every, scope } = whole.value;
        const period = periodAt(every, today);
        return fields.form(
          fields.text(fields.cell("name"), { label: own.name }),
          !isFixed &&
            h.div.class("columns columns-s").children(
              fields.select(fields.cell("every"), {
                label: own.every,
                options: Array.map(ReturnPeriod.literals, (value) => ({ value, label: own.lengths[value] })),
              }),
              fields.day(fields.cell("startsOn"), { label: own.startsOn, hint: own.anyDay }),
            ),
          !isFixed &&
            fields.select(
              {
                path: "scope._tag",
                value: scope._tag,
                set: (_tag) => ({
                  ...whole.value,
                  scope:
                    _tag === "ReverseCharge"
                      ? { _tag }
                      : { _tag, countries: scope._tag === "ReverseCharge" ? [] : scope.countries },
                }),
              },
              { label: own.scope, options: Array.map(scopes, (value) => ({ value, label: own.scopes[value] })) },
            ),
          !isFixed &&
            scope._tag !== "ReverseCharge" &&
            fields.several<string>(
              {
                path: "scope.countries",
                value: scope.countries,
                set: (next) => ({ ...whole.value, scope: { _tag: scope._tag, countries: next } }),
              },
              {
                label: scope._tag === "Within" ? own.countries : own.except,
                options: named(format, countries),
              },
            ),
          h.div
            .class("columns columns-s")
            .children(
              fields.integer(fields.cell("dueMonths"), { label: own.dueMonths, hint: own.dueMonthsHint }),
              fields.integer(fields.cell("dueDay"), { label: own.dueDay, hint: own.dueDayHint }),
              fields.optionalDay(fields.cell("endsOn"), { label: own.endsOn, hint: own.anyDay }),
            ),
          Option.match(readTerm(whole.value), {
            onNone: () => null,
            onSome: (term) =>
              h.div
                .attr("role", "status")
                .children(Facts(h, [[format.span(period), own.dueBy(format.day(dueOn(term, period)))]])),
          }),
          fields.finish(messages.common.save, back),
        );
      };

      return known === null
        ? AddForm(h, {
            props: {
              subject: null,
              initial: {
                name: "",
                every: "quarter",
                scope: { _tag: "Outside", countries: [] },
                startsOn: today,
                endsOn: null,
                dueMonths: 1,
                dueDay: noNumber,
              },
            },
            onEmit: { Sent: () => Finished.Finished() },
            view: inputs,
          })
        : EditForm(h, {
            props: { subject: known.id, initial: filled(Struct.omit(known, ["id", "periods"])) },
            onEmit: { Sent: () => Finished.Finished() },
            view: inputs,
          });
    },
  })
  .pipe(Component.provide([AddTaxReturn.layer, EditTaxReturn.layer]));
