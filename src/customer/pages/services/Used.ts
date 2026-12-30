/** How much a service uses of its space and of its traffic, as its panel told last. */
import { Array, Number, Option } from "effect";
import type { Html } from "effect/ui/html";

import { Meter } from "#components/Control";
import type { Wording } from "#components/Words";
import { measures } from "#domain/Metering";
import type { Usage } from "#domain/Services";
import type { Mailbox } from "#domain/SiteMail";
import { Metric } from "#domain/Vocabulary";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { toldText } from "#localization/Measures";

/** What is used up is red from here on. */
export const nearlyAll = 0.9;

export const sizeOf = ({ format }: Pick<Wording, "format">, megabytes: number): string =>
  format.fileSize(megabytes * 2 ** 20);

/** A size as far as the panel tells it, and the limit of it if there is one. */
export const usedOf = (
  words: Pick<Wording, "format">,
  { services: { usage: own } }: CustomerTexts,
  used: number | null,
  limit: number | null,
): string => {
  const told = used === null ? "–" : sizeOf(words, used);
  return limit === null ? told : own.of(told, sizeOf(words, limit));
};

/** What some mailboxes use together, if the panel tells it of all of them. */
export const usedTogether = (mailboxes: ReadonlyArray<Pick<Mailbox, "usedMegabytes">>): number | null =>
  Option.getOrNull(
    Option.map(
      Option.all(Array.map(mailboxes, ({ usedMegabytes }) => Option.fromNullOr(usedMegabytes))),
      Number.sumAll,
    ),
  );

/** Each thing of which its panel tells, with a bar where there is a limit. */
export const Meters = <M>(h: Html.H<M>, words: Wording, texts: CustomerTexts, usage: Usage) => {
  const { usage: own } = texts.services;
  return h.div.class("stack").children(
    ...Array.flatMap(Metric.literals, (metric) => {
      const reading = usage[metric];
      if (reading === undefined) return [];
      const { limit, used } = reading;
      const told = toldText(words, metric, used);
      return [
        h.div.key(metric).children(
          Meter(h, {
            label: words.messages.vocabulary.metric[metric],
            end: limit === null ? told : own.of(told, toldText(words, metric, limit)),
            value: used,
            most: limit,
            // Who has all the websites or mailboxes that they may have lacks nothing.
            isBad: measures[metric].isSize && limit !== null && used >= limit * nearlyAll,
          }),
        ),
      ];
    }),
  );
};
