/** What wsctl writes for somebody to copy into a shell. */
import { String } from "effect";

/** A word that a shell takes as it is. Most names need nothing for that. */
export const quoted = (word: string): string =>
  /^[\w@%+=:,./-]+$/u.test(word) ? word : `'${String.replaceAll("'", `'\\''`)(word)}'`;
