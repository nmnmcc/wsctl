/** Why something that wsctl does by itself has not worked, as it is written down for the staff. */
import { Cause, Option, Schema } from "effect";

import { Refused } from "#domain/Errors";
import type { Trouble } from "#domain/Trouble";

import { ModuleError } from "./modules/ModuleError.ts";

export const troubleOf = (cause: Cause.Cause<unknown>): Trouble => {
  const error = Option.getOrUndefined(Cause.findErrorOption(cause));
  if (Schema.is(Refused)(error)) return { _tag: "Rule", rule: error.rule, detail: error.detail ?? null };
  if (Schema.is(ModuleError)(error)) {
    const { detail, remedy } = error;
    return remedy === undefined ? { _tag: "Elsewhere", detail } : { _tag: "Rule", rule: remedy, detail: null };
  }
  return { _tag: "Fault" };
};
