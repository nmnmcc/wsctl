/**
 * What a mail server has found out about the sender of a mail, as it notes it in `Authentication-Results` (RFC 8601).
 * The note repeats what the sender says of themselves as well, such as the address in the envelope. So only what stands
 * where the server names a method counts, and nothing in quotes, in brackets or behind another name. A server that does
 * not escape what it repeats lets the sender end a comment or a quotation early. So a note that could be read in two ways
 * is not believed at all, and neither is what it says of DMARC if it does so twice, which no server does.
 */
import { Array, Equal, Option, pipe, String } from "effect";

import type { Finding, Findings } from "#domain/Incoming";
import type { Examination, Signature } from "#domain/MailDomains";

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

/** What a note says of each method that it names. */
const resultsIn = (note: string) =>
  pipe(
    ownWords(note),
    String.split(";"),
    Array.flatMap((part) => {
      const [, method, result] = /^\s*(dkim|dmarc|spf)\s*(?:\/\s*\d+\s*)?=\s*([a-z]+)/u.exec(part) ?? [];
      return method === undefined || result === undefined ? [] : [{ method, result }];
    }),
  );

/** What stands in one note, in small letters. One that the sender may have added something to says nothing. */
export const findingsIn = (whole: string): Findings => {
  const note = String.takeLeft(longest)(whole);
  if (!isPlain(note)) return { spf: "none", dkim: "none", dmarc: "none" };
  const results = resultsIn(note);
  const of = (name: keyof Findings) =>
    together(Array.flatMap(results, ({ method, result }) => (method === name ? [result] : [])));
  return { spf: of("spf"), dkim: of("dkim"), dmarc: namesDmarcTwice(note) ? "none" : of("dmarc") };
};

/** Nobody signs a mail more often. */
const mostSignatures = 10;

/** What a signature says of its key. The name of a domain or a key has no other signs. */
const signatureIn = (header: string): ReadonlyArray<Signature> => {
  const [, domain] = /(?:^|;)\s*d\s*=\s*([a-z0-9.-]{1,253})\s*(?:;|$)/u.exec(header) ?? [];
  const [, selector] = /(?:^|;)\s*s\s*=\s*([a-z0-9._-]{1,120})\s*(?:;|$)/u.exec(header) ?? [];
  return domain === undefined || selector === undefined ? [] : [{ domain, selector }];
};

/** Whether a method has held by what was said of it, or nothing if nothing was. */
const held = (results: ReadonlyArray<string>) => {
  if (Array.contains(results, "pass")) return true;
  // A server that could not ask for the record says nothing of what is in it.
  return Array.every(results, (result) => result === "temperror") ? null : false;
};

/**
 * What mail servers have found out about a mail of wsctl. Nobody but them has added something to it on its way, so each of
 * their notes counts, the last one first: some write one for each method, and some have a header of its own for SPF.
 */
export const examinationIn = (headersOf: (name: string) => ReadonlyArray<string>): Examination => {
  const notes = Array.map(headersOf("authentication-results"), (note) => ({
    server: /^[^\s;]*/u.exec(String.trim(ownWords(note)))?.[0] ?? "",
    results: resultsIn(note),
  }));
  const noted = (name: string) =>
    Option.map(
      Array.findFirst(notes, ({ results }) => Array.some(results, ({ method }) => method === name)),
      ({ results }) => Array.flatMap(results, ({ method, result }) => (method === name ? [result] : [])),
    );
  const received = Array.flatMap(Array.take(headersOf("received-spf"), 1), (note) => /^[a-z]+/u.exec(note) ?? []);
  const of = (name: string, besides: ReadonlyArray<string> = []) => held(Option.getOrElse(noted(name), () => besides));
  return {
    server: Option.getOrNull(
      Option.map(
        Array.findFirst(notes, ({ results, server }) => server !== "" && Array.isReadonlyArrayNonEmpty(results)),
        ({ server }) => server,
      ),
    ),
    SPF: of("spf", received),
    DKIM: of("dkim"),
    DMARC: of("dmarc"),
    signatures: Array.dedupeWith(
      Array.take(Array.flatMap(headersOf("dkim-signature"), signatureIn), mostSignatures),
      Equal.equals,
    ),
  };
};
