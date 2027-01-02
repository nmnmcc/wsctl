/** What a product costs by how much of something is used, on top of its price. It holds from the next month on, so that it never waits in the draft. */
import { Array, Option, Predicate, Record, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Table } from "#components/Table";
import { Words, type Wording } from "#components/Words";
import { ProductId } from "#domain/Ids";
import { measures, Quantity, Scheme, UsagePrices } from "#domain/Metering";
import type { Currency } from "#domain/Money";
import { noNumber } from "#domain/Problem";
import { Metric } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { usedText } from "#localization/Measures";

import { commands, queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetUsagePrices extends UiHttpApi.QueryService<GetUsagePrices>()("staff/GetUsagePrices", {
  ...queries,
  group: "catalog",
  endpoint: "usagePrices",
}) {}
class SetUsagePrices extends UiHttpApi.CommandService<SetUsagePrices>()("staff/SetUsagePrices", {
  ...commands,
  group: "catalog",
  endpoint: "setUsagePrices",
}) {}

type Values = typeof UsagePrices.Encoded;
type Usage = NonNullable<Values[Metric]>;
type Step = Usage["steps"][number];

const UsageForm = Form.about("UsagePriceForm", ProductId, {
  input: UsagePrices,
  command: SetUsagePrices,
  args: (payload, id) => ({ params: { id }, payload }),
});
const filled = Form.filled(UsagePrices);

/** The default currency comes first. It always has a price, from which those that are missing follow. */
type Currencies = Array.NonEmptyReadonlyArray<Currency>;

const stepFrom = (from: number, [{ code }]: Currencies): Step => ({ from, prices: { [code]: noNumber } });

/** The price of a step in a currency, or none. */
const priceIn = <Whole>(step: Form.Cell<Step, Whole>, { code }: Currency): Form.Cell<number | null, Whole> => {
  const { path, set, value: prices } = Form.at(step, "prices");
  return {
    path: `${path}.${code}`,
    value: Option.getOrNull(Record.get(prices, code)),
    set: (price) => set(price === null ? Record.remove(prices, code) : Record.set(prices, code, price)),
  };
};

const UsageInputs = <M>(
  h: Html.H<M>,
  words: Wording,
  { catalog: { products: own } }: StaffTexts,
  form: Fields.Parts<Values>,
  currencies: Currencies,
) => {
  const fields = Fields.of(h, words, form);
  const { metering, vocabulary } = words.messages;
  const [standard, ...others] = currencies;

  const steps = (metric: Metric, usage: Form.Cell<Usage, Values>) => {
    const { isSize } = measures[metric];
    const perUnit = isSize ? own.usage.perGigabyte : own.usage.perUnit;
    const unit = isSize ? own.usage.gigabytes : undefined;
    const { path, set, value } = Form.at(usage, "steps");
    const list: Form.Cell<ReadonlyArray<Step>, Values> = {
      path,
      value,
      // The first one stays, as something has to cost something.
      set: (next) => set(Array.isReadonlyArrayNonEmpty(next) ? next : value),
    };
    const rows = Array.map(Form.entriesOf(list), (step, index) => ({ step, index }));
    return h.div.class("stack").children(
      Table(h, words, {
        rows,
        empty: { add: null },
        key: ({ index }) => `${index}`,
        columns: [
          {
            name: own.usage.from,
            cell: ({ index, step }) =>
              index === 0
                ? usedText(words, metric, Quantity.make(0))
                : h.div
                    .class("cell-field")
                    .children(fields.quantity(Form.at(step, "from"), { label: own.usage.from, unit })),
          },
          {
            name: perUnit(standard.code),
            cell: ({ step }) => {
              const { path: at, set: change, value: price } = priceIn(step, standard);
              return h.div.class("cell-field").children(
                fields.unitPrice({ path: at, value: price ?? noNumber, set: change }, standard, {
                  label: perUnit(standard.code),
                  unit: standard.code,
                }),
              );
            },
          },
          ...Array.map(others, (currency) => ({
            name: perUnit(currency.code),
            cell: ({ step }: (typeof rows)[number]) =>
              h.div.class("cell-field").children(
                fields.optionalUnitPrice(priceIn(step, currency), currency, {
                  label: perUnit(currency.code),
                  unit: currency.code,
                  none: own.usage.byRate,
                }),
              ),
          })),
          {
            name: null,
            isShort: true,
            cell: ({ index }) =>
              index > 0 &&
              fields.changesBeside(
                "delete",
                words.messages.common.takeOut,
                fields.numberOf(index),
                Form.removed(list, index),
              ),
          },
        ],
      }),
      h.div(fields.changes(own.usage.addStep, Form.added(list, stepFrom(noNumber, currencies)), "add")),
    );
  };

  return fields.sheet(
    fields.group(
      "usage",
      { label: metering.title, hint: own.usage.hint },
      ...Array.map(Metric.literals, (metric) =>
        h.div.key(metric).children(
          fields.switched(
            fields.cell(metric),
            {
              label: vocabulary.metric[metric],
              start: { included: 0, scheme: "graduated", steps: [stepFrom(0, currencies)] },
            },
            (usage) =>
              // What it holds is called the same for each, so whoever only hears it is told for which it is.
              h.div
                .attrs({ role: "group", "aria-label": vocabulary.metric[metric] })
                .class("stack")
                .children(
                  h.div.class("columns").children(
                    fields.quantity(Form.at(usage, "included"), {
                      label: metering.includedMonthly,
                      unit: measures[metric].isSize ? own.usage.gigabytes : undefined,
                    }),
                    fields.select(Form.at(usage, "scheme"), {
                      label: own.usage.scheme,
                      options: Array.map(Scheme.literals, (value) => ({ value, label: metering.schemes[value] })),
                    }),
                  ),
                  steps(metric, usage),
                ),
          ),
        ),
      ),
    ),
    fields.save("side", undefined, metering.title),
  );
};

export const UsagePricing = Html.component({
  name: "UsagePricing",
  props: Schema.Struct({
    id: ProductId,
    /** Whether services of it use anything. If not, only what is set already is shown, so that it can be taken out. */
    isCounted: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { prices: { query: GetUsagePrices, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { currencies } = visit.site;
      return Loaded(h, words, h.queries.prices, (prices) =>
        h.div.children(
          (h.props.isCounted || Array.some(Record.values(prices), Predicate.isNotNull)) &&
            Array.isReadonlyArrayNonEmpty(currencies) &&
            UsageForm(h, {
              props: { subject: h.props.id, initial: filled(prices), success: texts.catalog.products.usage.saved },
              view: (form) => UsageInputs(h, words, texts, form, currencies),
            }),
        ),
      );
    },
  })
  .pipe(Component.provide([GetUsagePrices.layer, SetUsagePrices.layer]));
