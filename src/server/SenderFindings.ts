/**
 * What a mail server has found out about the sender of a mail, as it notes it in `Authentication-Results` (RFC 8601).
 * The note repeats what the sender says of themselves as well, such as the address in the envelope. So only what stands
 * where the server names a method counts, and nothing in quotes, in brackets or behind another name. A server that does
 * not escape what it repeats lets the sender end a comment or a quotation early. So a note that could be read in two ways
 * is not believed at all, and neither is what it says of DMARC if it does so twice, which no server does.
 */
import { Array, pipe, String } from "effect";

import type { Finding, Findings } from "#domain/Incoming";

/** Nobody notes more, and nobody has to read more of someone who does. */
const longest = 10_000;

/**
 * Whether quotation marks hold nothing by which the note could be read in two ways. Only an address in quotation marks can
 * have a bracket or a semicolon, and next to nobody has one. A server puts a signature or a reason in them.
 */
const isPlain = (note: string): boolean => /^(?:[^"\\]|"[^"\\;()]*"(?!@))*$/u.test(note);

/** The note without what stands in brackets, which can hold others. */
const ownWords = (note: string): string =>
  Array.reduce(note, { text: "", depth: 0 }, ({ depth, text }, sign) => {
    if (sign === "(") return { text, depth: depth + 1 };
    if (depth > 0) return { text, depth: sign === ")" ? depth - 1 : depth };
    return { text: `${text}${sign}`, depth };
  }).text;

const namesDmarcTwice = (note: string) => pipe(note, String.split(/\bdmarc\s*(?:\/\s*\d+\s*)?=/u), Array.length) > 2;

const failures = ["fail", "permerror", "policy", "softfail"];

/** One of several signatures is enough. */
const together = (results: ReadonlyArray<string>): Finding =>
  Array.contains(results, "pass")
    ? "pass"
    : Array.some(results, (one) => Array.contains(failures, one))
      ? "fail"
      : "none";

/** What stands in one note, in small letters. One that the sender may have added something to says nothing. */
export const findingsIn = (whole: string): Findings => {
  const note = String.takeLeft(longest)(whole);
  if (!isPlain(note)) return { spf: "none", dkim: "none", dmarc: "none" };
  const results = pipe(
    ownWords(note),
    String.split(";"),
    Array.flatMap((part) => {
      const [, method, result] = /^\s*(dkim|dmarc|spf)\s*(?:\/\s*\d+\s*)?=\s*([a-z]+)/u.exec(part) ?? [];
      return method === undefined || result === undefined ? [] : [{ method, result }];
    }),
  );
  const of = (name: keyof Findings) =>
    together(Array.flatMap(results, ({ method, result }) => (method === name ? [result] : [])));
  return { spf: of("spf"), dkim: of("dkim"), dmarc: namesDmarcTwice(note) ? "none" : of("dmarc") };
};
