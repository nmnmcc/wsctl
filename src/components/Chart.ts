/**
 * Numbers as bars. All of them are black, and one can be red: the one that
 * matters. Programs that read a page out find a list of names and numbers, and before it what the numbers come to.
 */
import { Array, Option, Order, pipe } from "effect";
import type { Html } from "effect/ui/html";

import type { Wording } from "./Words.ts";

export interface Bar {
  readonly label: string;
  readonly value: number;
  /** The number as people read it. */
  readonly written: string;
  /** Whether it is the one that matters, such as that of today. */
  readonly isHot?: boolean;
  /** Where a press on it leads, such as to what a month consists of. */
  readonly href?: string;
}

/** More names than this do not fit below their bars. Then only the first and the last are seen. */
const mostNames = 12;

/** From where to where each bar goes, as parts of the whole height or width. Those below zero go the other way. */
const drawn = (bars: ReadonlyArray<Bar>) => {
  const values = Array.map(bars, ({ value }) => value);
  const least = Math.min(0, ...values);
  const span = Math.max(0, ...values) - least || 1;
  const zero = -least / span;
  return {
    zero,
    bars: Array.map(bars, (bar) => {
      const part = Math.abs(bar.value) / span;
      return { ...bar, part, from: bar.value < 0 ? zero - part : zero };
    }),
  };
};

const byValue = Order.mapInput(Order.Number, ({ value }: Bar) => value);

/** What somebody sees at one glance: the lowest and the highest of them. Of a single one nothing is to be said. */
const glance = ({ messages: { common } }: Wording, bars: ReadonlyArray<Bar>): Option.Option<string> =>
  pipe(
    Option.some(bars),
    Option.filter(Array.isReadonlyArrayNonEmpty),
    Option.filter(({ length }) => length > 1),
    Option.map((all) => {
      const [least, most] = [Array.min(all, byValue), Array.max(all, byValue)];
      return least.value === most.value
        ? common.numbers.alike(most.written)
        : common.numbers.between(least.written, least.label, most.written, most.label);
    }),
  );

const chart =
  (look: string) =>
  <M>(h: Html.H<M>, words: Wording, title: string, all: ReadonlyArray<Bar>) => {
    const { bars, zero } = drawn(all);
    return (
      h.figure
        .class("chart", look, all.length > mostNames && "chart-dense")
        // Browsers do not call a figure by its caption.
        .attr("aria-label", title)
        .children(
          h.figcaption(title),
          ...Array.map(Option.toArray(glance(words, all)), (said) => h.p.class("unseen").children(said)),
          h.ol
            .style({ "--zero": `${zero}` })
            .children(
              ...Array.map(bars, ({ from, href, isHot = false, label, part, written }, index) =>
                h.li
                  .key(`${index}`)
                  .children(
                    href === undefined
                      ? h.span.class("chart-name").children(label)
                      : h.a.class("chart-name", "chart-link").attr("href", href).children(label),
                    h.span
                      .class("chart-plot")
                      .children(
                        h.span
                          .class("chart-bar", isHot && "chart-hot")
                          .style({ "--from": `${from}`, "--part": `${part}` }),
                      ),
                    h.span.class("chart-value").children(written),
                  ),
              ),
            ),
        )
    );
  };

/** Bars side by side, as time goes on. Their numbers are seen at the bar that is pointed at. */
export const Columns = chart("chart-columns");

/** Bars below each other, each with its name before it and its number behind it. */
export const Bars = chart("chart-bars");
