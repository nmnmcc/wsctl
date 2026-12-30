/** How much there is of something, in words: what a package holds, what of it is used, and what was chosen for an option. */
import { Struct } from "effect";

import { measures, type Quantity, thousandths, type UnitPrice } from "#domain/Metering";
import type { Currency } from "#domain/Money";
import type { ChosenOption } from "#domain/Services";
import type { InEach } from "#domain/Translated";
import type { Metric } from "#domain/Vocabulary";

import type { Format } from "./Format.ts";
import type { Messages, SharedMessages } from "./Messages.ts";
import type { Words } from "./Words.ts";

/** What a panel tells: megabytes, or how many there are. */
export const toldText = ({ format }: { readonly format: Format }, metric: Metric, amount: number): string =>
  measures[metric].isSize ? format.fileSize(amount * 2 ** 20) : format.number(amount);

export const limitText = (
  { format, messages }: { readonly format: Format; readonly messages: Pick<Messages, "vocabulary"> },
  metric: Metric,
  most: number | null,
): string => (most === null ? messages.vocabulary.unlimited : toldText({ format }, metric, most));

/** What is paid for by how much of it is used, in its unit. */
export const usedText = ({ format }: { readonly format: Format }, metric: Metric, used: Quantity): string =>
  measures[metric].isSize ? format.quantity(used) : format.number(used / thousandths);

/** What one of it costs: each month, unless it is all that went through. What is counted says by its name of what. */
export const unitPriceText = (
  { format, messages }: { readonly format: Format; readonly messages: Pick<SharedMessages, "metering" | "vocabulary"> },
  metric: Metric,
  { currency, price }: { readonly price: UnitPrice; readonly currency: Currency },
): string => {
  const each = format.unitPrice(price, currency);
  const { comesTo, isSize } = measures[metric];
  const unit = isSize ? messages.metering.perUnit(each, format.unitOfQuantity) : each;
  return comesTo === "average" ? messages.vocabulary.price.monthly(unit) : unit;
};

type Wording = Pick<Words<Pick<Messages, "vocabulary">>, "format" | "messages" | "translate">;

/** A quantity with what it counts, such as 50 GB. Many options say that with their name alone. */
export const quantityText = (
  { format, messages, translate }: Wording,
  quantity: number,
  unit: InEach<string>,
): string => {
  const count = format.number(quantity);
  return Struct.keys(unit).length === 0 ? count : messages.vocabulary.measured(count, translate(unit));
};

/** What was chosen for an option. */
export const choiceText = (words: Wording, { kind, quantity, unit, value }: typeof ChosenOption.Type): string =>
  kind === "quantity" ? quantityText(words, quantity, unit) : words.translate(value);
