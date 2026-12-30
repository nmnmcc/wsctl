import { Predicate } from "effect";

import type { Cycle } from "#domain/Cycle";
import type { Money } from "#domain/Money";

import type { Messages } from "./Messages.ts";
import type { Words } from "./Words.ts";

/** What something costs each time that it is paid: once in a cycle, or for as many years as a domain is renewed. */
export const priceWithTerm = (
  { format, messages: { vocabulary } }: Pick<Words<Pick<Messages, "vocabulary">>, "format" | "messages">,
  price: Money,
  term: Cycle | number,
): string => {
  const money = format.money(price);
  if (!Predicate.isNumber(term)) return vocabulary.price[term](money);
  return term === 1 ? vocabulary.price.annually(money) : vocabulary.priceOfYears(money, format.number(term));
};
