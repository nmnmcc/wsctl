import { pluralsOf } from "@nmnmcc/wsctl/plugin/catalog";

/** The form of a word with a number: one day, a million of days, two days. */
export const plural = pluralsOf<"one" | "many" | "other">("es");
