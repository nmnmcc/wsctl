/**
 * What a mail server has found out about the sender of a mail, as it notes it in `Authentication-Results` (RFC 8601).
 * The note repeats what the sender says of themselves as well, such as the address in the envelope. So only what stands
 * where the server names a method counts, and nothing in quotes, in brackets or behind another name. A server that does
 * not escape what it repeats lets the sender end a comment or a quotation early, which nothing here can tell from its
 * own words. But it says of DMARC once, so a note that names it twice has words of the sender in it.
 */
import { Array, pipe, String } from "effect";

import type { Finding, Findings } from "#domain/Incoming";

/** Nobody notes more, and nobody has to read more of someone who does. */
const longest = 10_000;

interface Reading {
  readonly text: string;
  /** In how many brackets it stands. */
  readonly depth: number;
  readonly isQuoted: boolean;
  readonly isEscaped: boolean;
}

const read = (reading: Reading, sign: string): Reading => {
  const { depth, isEscaped, isQuoted, text } = reading;
  if (isEscaped) return { ...reading, isEscaped: false };
  if (sign === "\\") return { ...reading, isEscaped: true };
  if (isQuoted) return { ...reading, isQuoted: sign !== '"' };
  if (sign === "(") return { ...reading, depth: depth + 1 };
  if (depth > 0) return { ...reading, depth: sign === ")" ? depth - 1 : depth };
  return sign === '"' ? { ...reading, isQuoted: true } : { ...reading, text: `${text}${sign}` };
};

const ownWords = (note: string): string =>
  Array.reduce(note, { text: "", depth: 0, isQuoted: false, isEscaped: false }, read).text;

const namesDmarcTwice = (note: string) => pipe(note, String.split(/\bdmarc\s*(?:\/\s*\d+\s*)?=/u), Array.length) > 2;

const failures = ["fail", "permerror", "policy", "softfail"];

/** One of several signatures is enough. */
const together = (results: ReadonlyArray<string>): Finding =>
  Array.contains(results, "pass")
    ? "pass"
    : Array.some(results, (one) => Array.contains(failures, one))
      ? "fail"
      : "none";

/** What stands in one note, in small letters. */
export const findingsIn = (note: string): Findings => {
  const results = pipe(
    ownWords(String.takeLeft(longest)(note)),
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
