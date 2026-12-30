/** What the lines of an invoice or a quote come to with taxes, while they are written. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Facts } from "#components/Show";
import { Words } from "#components/Words";
import { Currency } from "#domain/Money";
import { LinesInput } from "#domain/WrittenLines";
import { depositOf, sumsOf } from "#localization/Sums";

import { queries } from "../../Client.ts";

class SumLines extends UiHttpApi.QueryService<SumLines>()("staff/SumLines", {
  ...queries,
  group: "staffBilling",
  endpoint: "sumLines",
}) {}

const isLine = Schema.is(LinesInput.fields.lines.value);
type LinesWritten = (typeof LinesInput.Encoded)["lines"];

/** Those lines of a form that have an amount already. */
export const summable = (
  payer: LinesInput["payer"],
  lines: LinesWritten,
  deposit: LinesInput["deposit"] = null,
): LinesInput | null => {
  const written = Array.filter(
    Array.map(lines, ({ amount, taxable, taxClassId }) => ({ amount, taxable, taxClassId })),
    isLine,
  );
  return Array.isReadonlyArrayNonEmpty(written) ? { payer, deposit, lines: written } : null;
};

export const LinesTotal = Html.component({
  name: "LinesTotal",
  props: Schema.Struct({ currency: Currency, input: Schema.NullOr(LinesInput) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words },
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
      const { words } = h.reads;
      const { currency } = h.props;
      return h.div.attrs({ "aria-live": "polite", "aria-atomic": "true" }).children(
        Option.getOrNull(
          Option.map(AsyncResult.value(h.queries.sum), (sum) =>
            Facts(
              h,
              Array.map(
                [...sumsOf({ ...sum, currency }, words), ...depositOf({ ...sum, currency }, words)],
                ({ isTotal, label, value }) => [label, isTotal ? h.strong(value) : value],
              ),
            ),
          ),
        ),
      );
    },
  })
  .pipe(Component.provide(SumLines.layer));
