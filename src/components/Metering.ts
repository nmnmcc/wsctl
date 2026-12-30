/** What is paid for by how much of it is used: what a unit costs, what a service has used, and what that may cost. */
import { Array } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { ClosedMeter, ServiceUse, Statement, Tariff, UsageLimit, UsageOffer } from "#domain/Metering";
import type { Currency } from "#domain/Money";
import type { Metric } from "#domain/Vocabulary";
import { usedText } from "#localization/Measures";

import type { Fields } from "./Fields.ts";
import * as Form from "./Form.ts";
import { Part } from "./Record.ts";
import { Table } from "./Table.ts";
import type { Wording } from "./Words.ts";

/** What a unit costs, step by step. That is said in words, which may take a second line where a number may not. */
const Prices = <M>(
  h: Html.H<M>,
  words: Wording,
  currency: Currency,
  { metric, tariff: { scheme, steps } }: { readonly metric: Metric; readonly tariff: Tariff },
) => {
  const { format, messages } = words;
  const { metering: own } = messages;
  return h.div.children(
    ...Array.map(steps, ({ from, price }, index) => {
      const each = own.each[metric](format.unitPrice(price, currency));
      return h.div.key(`${from}`).children(index === 0 ? each : own.beyond(each, usedText(words, metric, from)));
    }),
    steps.length > 1 && h.div.class("faint small").children(own.schemes[scheme]),
  );
};

/** What a plan costs by use, for whoever has not chosen it yet. */
export const OfferedUse = <M>(
  h: Html.H<M>,
  words: Wording,
  currency: Currency,
  offered: Array.NonEmptyReadonlyArray<UsageOffer>,
) => {
  const { messages } = words;
  const { metering: own, vocabulary } = messages;
  return Part(
    h,
    { title: own.title },
    Table(h, words, {
      rows: offered,
      key: ({ metric }) => metric,
      empty: { add: null },
      columns: [
        // Without another column at its side, each of them keeps its name in a narrow window, as the price needs it.
        { name: own.measured, cell: ({ metric }) => vocabulary.metric[metric], isBeside: true },
        {
          name: own.includedMonthly,
          isNumber: true,
          cell: ({ metric, tariff }) => usedText(words, metric, tariff.included),
        },
        { name: messages.document.unitPrice, cell: (offer) => Prices(h, words, currency, offer) },
      ],
    }),
  );
};

const usedOf = (
  words: Wording,
  { metric, statement: { used } }: { readonly metric: Metric; readonly statement: Statement },
) => (used === null ? null : usedText(words, metric, used));

/** What counts in this month, and what it costs until now. */
export const RunningMeters = <M>(h: Html.H<M>, words: Wording, { cost, running }: ServiceUse) => {
  const { format, messages } = words;
  const { metering: own, vocabulary } = messages;
  return Table(h, words, {
    rows: running,
    key: (meter) => meter.id,
    empty: { add: null },
    columns: [
      { name: own.measured, cell: ({ metric }) => vocabulary.metric[metric] },
      { name: own.used, isNumber: true, cell: (meter) => usedOf(words, meter) },
      {
        name: own.included,
        isNumber: true,
        cell: ({ metric, statement }) => usedText(words, metric, statement.included),
      },
      { name: messages.document.unitPrice, cell: (meter) => Prices(h, words, cost.currency, meter) },
      { name: own.cost, isNumber: true, cell: (meter) => format.money(meter.cost) },
    ],
    sums: [{ label: own.untilNow, value: format.money(cost), isTotal: true }],
  });
};

/** What was counted in the months before, each with the invoice that it is on. */
export const PastMeters = <M, C extends View.Children<M>[number]>(
  h: Html.H<M>,
  words: Wording,
  past: ReadonlyArray<ClosedMeter>,
  invoiceOf: (invoice: NonNullable<ClosedMeter["invoice"]>) => C,
) => {
  const { format, messages } = words;
  const { document, metering: own, vocabulary } = messages;
  return Table(h, words, {
    rows: past,
    key: (meter) => meter.id,
    empty: { add: null },
    columns: [
      { name: own.period, cell: ({ from, until }) => format.span({ from, until }) },
      { name: own.measured, cell: ({ metric }) => vocabulary.metric[metric] },
      { name: own.used, isNumber: true, cell: (meter) => usedOf(words, meter) },
      { name: own.cost, isNumber: true, cell: (meter) => format.money(meter.cost) },
      { name: document.invoice, cell: ({ invoice }) => (invoice === null ? null : invoiceOf(invoice)) },
    ],
  });
};

/** What a month may cost, and what happens then. */
export const limitIn = ({ format, messages }: Wording, currency: Currency, limit: UsageLimit | null): string => {
  const { metering: own } = messages;
  if (limit === null) return own.noLimit;
  return (limit.stops ? own.stopsAt : own.tellsAt)(format.money({ amount: limit.amount, currency }));
};

/** The fields with which it is set. */
export const limitFields = <M, Whole extends object>(
  { messages }: Wording,
  fields: Fields<M, Whole>,
  { path, set, value }: Form.Cell<typeof UsageLimit.Encoded | null, Whole>,
  currency: Currency,
) => {
  const { metering: own } = messages;
  return [
    fields.optionalAmount(
      {
        path: `${path}.amount`,
        value: value?.amount ?? null,
        set: (amount) => set(amount === null ? null : { amount, stops: value?.stops ?? false }),
      },
      currency,
      { label: own.limit, hint: own.limitHint, none: own.noLimit },
    ),
    value !== null && fields.checkbox(Form.at({ path, set, value }, "stops"), { label: own.stops }),
  ] as const;
};
