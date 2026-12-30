/** Work on several records at once, of which some may be refused. */
import { Schema } from "effect";

import { Reason } from "./Errors.ts";

/** Something is done to so many records at once. */
export const mostAtOnce = 200;

/** Some records of a kind, each once, or none. */
export const few = <S extends Schema.Constraint>(id: S) =>
  Schema.Array(id).check(Schema.isMaxLength(mostAtOnce), Schema.isUnique());

/** At least one record of a kind. */
export const some = <S extends Schema.Constraint>(id: S) => few(id).check(Schema.isMinLength(1));

/** What was left as it was, and why. All others were done. */
export const Refusals = <S extends Schema.Constraint>(id: S) => Schema.Array(Schema.Struct({ id, ...Reason.fields }));
