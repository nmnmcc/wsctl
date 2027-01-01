/** The options of a product as they are chosen in a form, which holds something for each of them. */
import { Array, Option, pipe, Record, Schema, Struct } from "effect";

import type { Choices } from "#domain/Choice";
import { OptionId, OptionValueId } from "#domain/Ids";
import { isWithin, type Range } from "#domain/Options";
import type { ServiceOption } from "#domain/Upgrades";

import type * as Fields from "./Fields.ts";
import * as Form from "./Form.ts";
import type { Wording } from "./Words.ts";

/** What was chosen for an option. None of it means that the option is switched off. */
const Setting = Schema.Struct({
  value: OptionValueId,
  quantity: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1_000_000 })),
});

/** What was chosen for each option. */
export const Settings = Schema.Record(OptionId, Setting);
export type Settings = typeof Settings.Encoded;

export const choicesOf = (settings: typeof Settings.Type): Choices =>
  Array.filter(Record.values(settings), ({ quantity }) => quantity > 0);

/** The options as they are set. Of one that is not chosen there is as little as can be, with its first value at hand. */
export const settingsOf = (options: ReadonlyArray<ServiceOption>, choices: typeof Choices.Encoded): Settings =>
  Record.fromEntries(
    Array.map(options, ({ id, kind, minimum, values }) => [
      id,
      pipe(
        Array.findFirst(choices, ({ value }) => Array.some(values, (offered) => offered.id === value)),
        Option.getOrElse(() => ({ value: values[0].id, quantity: { select: 1, toggle: 0, quantity: minimum }[kind] })),
      ),
    ]),
  );

/** How many there can be of something, in words. */
const rangeText = ({ format, messages }: Wording, { maximum, minimum, step }: Range): string => {
  const { change } = messages.common;
  const least = format.number(minimum);
  const range = maximum === null ? change.atLeast(least) : change.between(least, format.number(maximum));
  return step === 1 ? range : change.inSteps(range, format.number(step));
};

/**
 * How many there are to be of something. The form does not know the range of an option, so what is out of it is marked here,
 * while one types. Whoever has so many already keeps them.
 */
export const CountField = <M, Whole extends object>(
  words: Wording,
  fields: Fields.Fields<M, Whole>,
  cell: Form.Cell<number, Whole>,
  range: Range,
  { held, ...labelled }: { readonly label: string; readonly unit: string | undefined; readonly held: number | null },
) => {
  const hint = rangeText(words, range);
  const isFine = !Number.isFinite(cell.value) || cell.value === held || isWithin(range, cell.value);
  return fields.integer(cell, { ...labelled, hint, refused: isFine ? undefined : hint });
};

/** One option, with what it adds to the price of a service, which has some of them already. */
export const ChoiceField = <M, Whole extends object>(
  words: Wording,
  fields: Fields.Fields<M, Whole>,
  settings: Form.Cell<Settings, Whole>,
  had: Choices,
  { id, kind, name, unit, values, ...range }: ServiceOption,
) => {
  const { change } = words.messages.common;
  const setting = Form.at(settings, id);
  const price = (value: ServiceOption["values"][number]) => words.format.money(value.price);
  const label = words.translate(name);
  if (kind === "select") {
    return fields.select(Form.at(setting, "value"), {
      label,
      options: Array.map(values, (value) => ({
        value: value.id,
        label:
          value.price.amount > 0
            ? change.priced(words.translate(value.name), price(value))
            : words.translate(value.name),
      })),
    });
  }
  const quantity = Form.at(setting, "quantity");
  const [only] = values;
  return kind === "toggle"
    ? fields.checkbox(
        { path: quantity.path, value: quantity.value > 0, set: (isOn) => quantity.set(isOn ? 1 : 0) },
        { label: only.price.amount > 0 ? change.priced(label, price(only)) : label },
      )
    : CountField(words, fields, quantity, range, {
        label: only.price.amount > 0 ? change.priced(label, change.each(price(only))) : label,
        unit: words.translate(unit),
        held: Option.getOrNull(
          Option.map(
            Array.findFirst(had, ({ value }) => value === only.id),
            Struct.get("quantity"),
          ),
        ),
      });
};
