/** What the lines of an invoice or a quote come to with taxes, while they are written. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Reckoning } from "#components/Totals";
import { Words } from "#components/Words";
import { Currency, perhaps } from "#domain/Money";
import { LinesInput } from "#domain/WrittenLines";
import { depositOf, sumsOf } from "#localization/Sums";

import { queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class SumLines extends UiHttpApi.QueryService<SumLines>()("staff/SumLines", {
  ...queries,
  group: "staffBilling",
  endpoint: "sumLines",
}) {}

const isLine = Schema.is(LinesInput.fields.lines.value);
type LinesWritten = (typeof LinesInput.Encoded)["lines"];

type Summable = LinesWritten[number];

/** Those lines of a form that have an amount already. */
export const summable = (
  payer: LinesInput["payer"],
  lines: ReadonlyArray<Summable>,
  deposit: LinesInput["deposit"] = null,
): LinesInput | null => {
  const written = Array.filter(
    Array.map(lines, ({ amount, renewal, taxable, taxClassId }) => ({
      amount,
      taxable,
      taxClassId,
      ...(renewal === undefined ? {} : { renewal }),
    })),
    isLine,
  );
  return Array.isReadonlyArrayNonEmpty(written) ? { payer, deposit, lines: written } : null;
};

export const LinesTotal = Html.component({
  name: "LinesTotal",
  props: Schema.Struct({
    currency: Currency,
    input: Schema.NullOr(LinesInput),
    /** What of it is shown: the sum with its taxes, or how it is paid, now, later and for each further period. */
    part: Schema.Literals(["sum", "payment"]),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    sum: {
      query: SumLines,
      args: ({ props: { input } }) => (input === null ? undefined : { payload: input }),
      debounce: "300 millis",
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { currency, part } = h.props;
      const { vocabulary } = words.messages;
      return h.div.attrs({ "aria-live": "polite", "aria-atomic": "true" }).children(
        Option.getOrNull(
          Option.map(AsyncResult.value(h.queries.sum), (sum) =>
            Reckoning(
              h,
              part === "sum"
                ? sumsOf({ ...sum, currency }, words)
                : [
                    ...depositOf({ ...sum, currency }, words),
                    ...Array.map(sum.renewals, ({ cycle, isEstimate, total: amount }) => ({
                      label: texts.billing.quote.renewal(vocabulary.cycle[cycle]),
                      value: words.format.money(perhaps(isEstimate, { amount, currency })),
                      isTotal: false,
                    })),
                  ],
            ),
          ),
        ),
      );
    },
  })
  .pipe(Component.provide(SumLines.layer));
