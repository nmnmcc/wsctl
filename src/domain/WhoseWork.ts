/** By whom the staff do things: how a list of them is narrowed down by that. */
import { Schema } from "effect";

import { AdminId } from "./Ids.ts";

/** What is given to the one who asks or to nobody, only what is given to nobody, or what this administrator has. */
export const WhoseWork = Schema.Union([Schema.Literals(["mine", "nobody"]), AdminId]);
export type WhoseWork = typeof WhoseWork.Type;
