/** The forms for a tax rule, and for all those of the European Union at once. */
import { Array, Option, pipe, Schema } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import { PlaceForm } from "#components/Address";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Facts } from "#components/Show";
import type { Wording } from "#components/Words";
import type { Address } from "#domain/Address";
import { Amount } from "#domain/Amount";
import { TaxRuleId } from "#domain/Ids";
import { india } from "#domain/IndianTax";
import { type Currency, perhaps } from "#domain/Money";
import { noNumber } from "#domain/Problem";
import { Rate } from "#domain/Rate";
import type { SettingsForm } from "#domain/Settings";
import { charges } from "#domain/Tax";
import type { TaxClassName } from "#domain/TaxClasses";
import {
  applied,
  MemberState,
  taxation,
  TaxRuleInput,
  type TaxRuleView,
  type UnionProposal,
  UnionRules,
} from "#domain/TaxRules";
import { paid } from "#domain/TaxTrial";
import { CountryCode } from "#domain/Text";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { countries } from "#localization/Names";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";

const group = "setup";

class AddTaxRule extends UiHttpApi.CommandService<AddTaxRule>()("staff/AddTaxRule", {
  ...commands,
  group,
  endpoint: "addTaxRule",
}) {}
class EditTaxRule extends UiHttpApi.CommandService<EditTaxRule>()("staff/EditTaxRule", {
  ...commands,
  group,
  endpoint: "editTaxRule",
}) {}
class AddUnion extends UiHttpApi.CommandService<AddUnion>()("staff/AddUnionTaxRules", {
  ...commands,
  group,
  endpoint: "addUnionTaxRules",
}) {}

export const AddForm = Form.make("AddForm", {
  input: TaxRuleInput,
  command: AddTaxRule,
  args: (payload) => ({ payload }),
});
export const EditForm = Form.about("EditForm", TaxRuleId, {
  input: TaxRuleInput,
  command: EditTaxRule,
  args: (payload, id) => ({ params: { id }, payload }),
});
export const UnionForm = Form.make("UnionForm", {
  input: UnionRules,
  command: AddUnion,
  args: (payload) => ({ payload }),
});
export const layers = [AddTaxRule.layer, EditTaxRule.layer, AddUnion.layer] as const;

type Values = typeof TaxRuleInput.Encoded;
export const filled = Form.filled(TaxRuleInput);
export const blank: Values = {
  name: {},
  source: { _tag: "Fixed", rate: noNumber },
  taxClassId: null,
  country: null,
  area: null,
  level: 1,
};

/** What there is already, by which a rule is tried and a state is offered whose rate it can follow. */
export interface Around {
  readonly home: Pick<Address, "area" | "country"> | null;
  readonly currency: Currency;
  readonly rules: ReadonlyArray<TaxRuleView>;
  readonly settings: SettingsForm;
  readonly taxClasses: ReadonlyArray<TaxClassName>;
  /** The countries in which a service knows the rate of each address. */
  readonly asked: ReadonlyArray<CountryCode>;
}

const isMemberState = Schema.is(MemberState);

/**
 * In place of the code of a country: a rate that somebody enters, one that is divided between the union and the states, and
 * one that a service tells for each address.
 */
const entered = "Fixed";
const divided = "Divided";
const told = "Asked";

/** What the tax of India is called, whose parts have names of their own on invoices. */
const indian = { en: "GST" };

export const ruleFields = <M>(
  h: Html.H<M>,
  words: Wording,
  { setup }: StaffTexts,
  form: Fields.Parts<Values>,
  { asked, currency, home, rules, settings, taxClasses }: Around,
) => {
  const own = setup.taxRules;
  const { format, language, translate } = words;
  const { common } = words.messages;
  const fields = Fields.of(h, words, form);
  const { area, country, level, taxClassId } = form.whole.value;
  const { path, set, value: source } = fields.cell("source");

  /** The rate that a state has here already. That of another one is only known once it was asked for. */
  const rateNow =
    source._tag !== "Published"
      ? Option.some(source.rate)
      : pipe(
          Array.findFirst(rules, (rule) => rule.source._tag === "Published" && rule.source.country === source.country),
          Option.map(({ rate }) => rate),
        );
  const follows = source._tag === "Published" ? source.country : null;
  /** Its own rate and the one of the operator, as far as anybody publishes them. */
  const offered = area === null ? Array.dedupe(Array.filter([country, home?.country, follows], isMemberState)) : [];

  const mayDivide = country === india && area === null && level === 1;
  const isAskedIn = (one: string | null) => Array.some(asked, (each) => each === one);
  // What a rule says already stays as it is while the service is off.
  const mayAsk = level === 1 && (isAskedIn(country) || source._tag === told);

  /** What a person there would pay for something that costs a hundred, by the rule as it stands in the form. */
  const trial = () => {
    const draft = Option.flatMap(rateNow, (entry) =>
      Option.all({
        rate: Schema.decodeOption(Rate)(entry),
        rule: Schema.decodeOption(TaxRuleInput)(
          source._tag === "Published"
            ? { ...form.whole.value, source: { _tag: "Fixed", rate: entry } }
            : form.whole.value,
        ),
      }),
    );
    if (Option.isNone(draft)) return null;
    const { rate, rule } = draft.value;
    const at = rule.country ?? home?.country;
    if (at === undefined) return null;
    const price = Amount.make(100 * 10 ** currency.decimals);
    const money = (amount: Amount) => format.money({ amount, currency });
    const { totals } = paid(
      // It comes before those that are there, so that it counts and not the one whose place it takes.
      taxation(
        Array.map([{ ...rule, rate }, ...rules], applied),
        { ...settings, taxes: true, companyAddress: home },
        {},
        asked,
      ),
      { country: at, kind: "person", area: rule.area ?? "" },
      price,
      rule.taxClassId,
    );
    const expected = (amount: Amount) => format.money(perhaps(totals.isEstimate, { amount, currency }));
    return h.section
      .class("stack")
      .children(
        h.h3(own.trial),
        Facts(h, [
          [own.net, money(totals.subtotal)],
          ...Array.map(
            charges(totals, translate),
            (tax) =>
              [tax.rate === null ? tax.name : `${tax.name} ${format.rate(tax.rate)}`, expected(tax.amount)] as const,
          ),
          [own.total, h.strong(expected(totals.total))],
        ]),
      );
  };

  const region = { path: "area", value: area, set: (next: string | null) => ({ ...form.whole.value, area: next }) };
  /** The areas of another country have other codes, and its state another rate. */
  const moved = (next: string | null): Values => ({
    ...form.whole.value,
    country: next,
    area: null,
    source:
      follows !== null && follows === country
        ? next !== null && isMemberState(next)
          ? { _tag: "Published", country: next }
          : { _tag: "Fixed", rate: noNumber }
        : (source._tag === "Divided" && next !== india) || (source._tag === "Asked" && !isAskedIn(next))
          ? { _tag: "Fixed", rate: source.rate }
          : source,
  });
  const sourced = (next: string): Values => {
    const rate = Option.getOrElse(rateNow, () => noNumber);
    return next === divided
      ? { ...form.whole.value, name: indian, source: { _tag: "Divided", rate } }
      : {
          ...form.whole.value,
          source: next === entered || next === told ? { _tag: next, rate } : { _tag: "Published", country: next },
        };
  };

  return fields.form(
    Array.isReadonlyArrayNonEmpty(taxClasses) &&
      fields.optionalSelect<string>(
        { path: "taxClassId", value: taxClassId, set: (next) => ({ ...form.whole.value, taxClassId: next }) },
        {
          label: own.classes.one,
          none: own.classes.everything,
          options: Array.map(taxClasses, ({ id, name }) => ({ value: id, label: name })),
        },
      ),
    PlaceForm(h, {
      props: { country: Schema.decodeUnknownOption(CountryCode)(country), language },
      view: ({ codes, place }) =>
        h.div.class("columns").children(
          fields.optionalSelect(
            { path: "country", value: country, set: moved },
            { label: common.country, none: own.everywhere, options: countries(format, codes) },
          ),
          pipe(
            place,
            Option.filter(({ parts }) => area !== null || Array.some(parts, ({ part }) => part === "area")),
            Option.match({
              onNone: () => null,
              onSome: ({ areas }) =>
                Array.isReadonlyArrayNonEmpty(areas)
                  ? fields.optionalSelect(region, {
                      label: own.area,
                      none: own.wholeCountry,
                      options: Array.map(areas, ({ code, name: label }) => ({ value: code, label })),
                    })
                  : fields.optionalText(region, { label: own.area }),
            }),
          ),
        ),
    }),
    h.div.class("columns").children(
      (mayDivide || mayAsk || Array.isReadonlyArrayNonEmpty(offered)) &&
        fields.select<string>(
          { path, value: follows ?? source._tag, set: sourced },
          {
            label: own.source,
            hint: source._tag === "Divided" ? own.dividedHint : undefined,
            options: [
              { value: entered, label: own.fixed },
              ...(mayDivide ? [{ value: divided, label: own.divided }] : []),
              ...(mayAsk ? [{ value: told, label: own.byAddress }] : []),
              ...Array.map(offered, (code) => ({ value: code, label: own.publishedIn(format.country(code)) })),
            ],
          },
        ),
      source._tag !== "Published" &&
        fields.rate(
          { path: `${path}.rate`, value: source.rate, set: (rate) => set({ ...source, rate }) },
          { label: own.rate, hint: source._tag === "Asked" ? own.byAddressHint : undefined },
        ),
    ),
    // Its parts have the names and the levels that the law gives them.
    ...(source._tag === "Divided"
      ? []
      : [
          fields.translated(fields.cell("name"), { label: setup.name, hint: own.nameHint }),
          fields.radios(
            {
              path: "level",
              value: level === 1 ? "1" : "2",
              set: (next): Values =>
                next === "1"
                  ? { ...form.whole.value, level: 1 }
                  : {
                      ...form.whole.value,
                      level: 2,
                      // A service tells one rate for everything that is taxed at an address.
                      source: source._tag === "Asked" ? { _tag: "Fixed", rate: source.rate } : source,
                    },
            },
            {
              label: own.level,
              options: [
                { value: "1", label: own.first },
                { value: "2", label: own.second },
              ],
            },
          ),
        ]),
    trial(),
    fields.finish(common.save, StaffRoute.TaxRules.href()),
  );
};

/** The form that adds the rules that the European Union still lacks. */
export const unionFields = <M>(
  h: Html.H<M>,
  words: Wording,
  { setup }: StaffTexts,
  form: Fields.Parts<typeof UnionRules.Encoded>,
  { missing, home }: { readonly missing: typeof UnionProposal.Type; readonly home: string | null },
) => {
  const own = setup.taxRules;
  const { format } = words;
  const fields = Fields.of(h, words, form);
  const { way } = form.whole.value;
  const adds = way !== "none";
  return fields.form(
    fields.radios(
      { path: "way", value: way, set: (next) => ({ ...form.whole.value, way: next }) },
      {
        label: own.unionSales,
        options: [
          { value: "theirs", label: own.ofDestination },
          ...(home !== null && isMemberState(home)
            ? [{ value: "ours" as const, label: own.publishedIn(format.country(home)) }]
            : []),
          { value: "none", label: own.unsold },
        ],
      },
    ),
    adds && fields.translated(fields.cell("name"), { label: setup.name, hint: own.nameHint }),
    adds &&
      Facts(h, [
        [own.unionMissing, format.list(Array.map(countries(format, missing.countries), ({ label }) => label))],
        [own.unionUntaxed, Array.isReadonlyArrayNonEmpty(missing.areas) && own.unionAreas],
      ]),
    fields.finish(
      adds ? own.unionAdd(format.count(missing.countries.length + missing.areas.length)) : words.messages.common.save,
      StaffRoute.TaxRules.href(),
    ),
  );
};
