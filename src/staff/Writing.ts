/** How the days and the amounts of a table can be written that somebody uploads. */
import { Array } from "effect";

import { dayExamples, DayOrder, decimalExamples, DecimalMark } from "#domain/Imports";

export const dayChoices = Array.map(DayOrder.literals, (value) => ({
  value,
  label: Array.join(dayExamples[value], " · "),
}));
export const decimalChoices = Array.map(DecimalMark.literals, (value) => ({ value, label: decimalExamples[value] }));
