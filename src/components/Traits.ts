/** What plans have, beside each other. */
import { Array, Option, Record } from "effect";

import type { StaffPlans } from "#domain/Upgrades";

import type { Column } from "./Table.ts";
import type { Wording } from "./Words.ts";

/** A column for each thing by which some plans are compared. */
export const traitColumns = <Row>(
  { messages, translate }: Wording,
  traits: StaffPlans["traits"],
  traitsOf: (row: Row) => StaffPlans["plans"][number]["traits"],
): ReadonlyArray<Column<Row, string>> =>
  Array.map(traits, ({ id, name }) => ({
    name: translate(name),
    cell: (row) =>
      Option.match(Record.get(traitsOf(row), id), {
        onNone: () => "–",
        onSome: (value) => translate(value) || messages.common.yes,
      }),
  }));
