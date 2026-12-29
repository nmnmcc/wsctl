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

/** What a server says of one method: what has come of it and, if it says so, of which domain. */
interface Result {
  readonly method: string;
  readonly result: string;
  readonly domain: string | null;
}

/** One note of a mail server, and how that calls itself, if it does. */
interface Note {
  readonly server: string | null;
  readonly results: ReadonlyArray<Result>;
}

const silent: Note = { server: null, results: [] };

/** A name with what stands behind it, which can be in quotation marks. */
const property = /([a-z][a-z.-]*)\s*=\s*(?:"([^"]*)"|([^\s";]*))/gu;

/** The domain in the first of some properties that a server names. An address has it at its end. */
const domainIn = (text: string, names: ReadonlyArray<string>): string | null =>
  pipe(
    Array.fromIterable(String.matchAll(property)(text)),
    Array.findFirst(([, name = "", quoted, plain = ""]) =>
      Array.contains(names, name)
        ? Option.fromNullishOr(/(?:^|@)([a-z0-9.-]+)$/u.exec(quoted ?? plain)?.[1])
        : Option.none(),
    ),
    Option.getOrNull,
  );

/** Where a server says of which domain a method has held. */
const subjects = new Map([
  ["dkim", ["header.d", "header.i"]],
  ["dmarc", ["header.from"]],
  ["spf", ["smtp.mailfrom"]],
]);

/** What stands in one note, in small letters. One that the sender may have added something to says nothing. */
const noteIn = (whole: string): Note => {
  const note = String.takeLeft(longest)(whole);
  if (!isPlain(note)) return silent;
  const own = ownWords(note);
  const results = pipe(
    String.split(own, ";"),
    Array.flatMap((part): ReadonlyArray<Result> => {
      const [, method, result] = /^\s*(dkim|dmarc|spf)\s*(?:\/\s*\d+\s*)?=\s*([a-z]+)/u.exec(part) ?? [];
      if (method === undefined || result === undefined) return [];
      return [{ method, result, domain: domainIn(part, subjects.get(method) ?? []) }];
    }),
  );
  return {
    // Some begin with what they have found instead.
    server: /^\s*([^\s;=]+)(?=[\s;]|$)/u.exec(own)?.[1] ?? null,
    results: namesDmarcTwice(note) ? Array.filter(results, ({ method }) => method !== "dmarc") : results,
  };
};

/** What the server of the operator has found out about the sender of a mail that anyone can have sent. */
export const findingsIn = (whole: string): Findings => {
  const { results } = noteIn(whole);
  const of = (name: keyof Findings) =>
    together(Array.flatMap(results, ({ method, result }) => (method === name ? [result] : [])));
  return { spf: of("spf"), dkim: of("dkim"), dmarc: of("dmarc") };
};

/** The same in a header that is there for SPF alone (RFC 7208). It ends with who has looked, unless they do not say it. */
const receivedIn = (whole: string): Note => {
  const note = String.takeLeft(longest)(whole);
  if (!isPlain(note)) return silent;
  const own = ownWords(note);
  const [result] = /^\s*[a-z]+/u.exec(own) ?? [];
  return {
    server: domainIn(own, ["receiver"]),
    results:
      result === undefined
        ? []
        : [{ method: "spf", result: String.trim(result), domain: domainIn(own, ["envelope-from"]) }],
  };
};

/** Nobody signs a mail more often. */
const mostSignatures = 10;

/** What a signature says of its key. The name of a domain or a key has no other signs. */
const signatureIn = (header: string): ReadonlyArray<Signature> => {
  const [, domain] = /(?:^|;)\s*d\s*=\s*([a-z0-9.-]{1,253})\s*(?:;|$)/u.exec(header) ?? [];
  const [, selector] = /(?:^|;)\s*s\s*=\s*([a-z0-9._-]{1,120})\s*(?:;|$)/u.exec(header) ?? [];
  return domain === undefined || selector === undefined ? [] : [{ domain, selector }];
};

const isBelow = (name: string, above: string) => name === above || String.endsWith(`.${above}`)(name);

/** Whether what holds for one domain can prove the other: one is the other, or a part of it. */
export const isAligned = (one: string, other: string): boolean => isBelow(one, other) || isBelow(other, one);

/**
 * What a result says of a domain, if it says anything. That a signature of somebody else holds, such as the service that
 * sends, says that there is none of the domain. The envelope can be somebody else's as well, and then nobody has looked at
 * the domain. DMARC is about nothing but the domain, and a server need not name it.
 */
const saidOf =
  (domain: string) =>
  ({ domain: of, method, result }: Result): ReadonlyArray<string> => {
    if (of === null) return method !== "dmarc" && result === "pass" ? [] : [result];
    if (isAligned(of, domain)) return [result];
    return method === "dkim" ? ["none"] : [];
  };

/** Whether a method has held by what was said of it, or nothing if nothing was. */
const held = (results: ReadonlyArray<string>) => {
  if (Array.contains(results, "pass")) return true;
  // A server that could not ask for the record says nothing of what is in it.
  return Array.isReadonlyArrayEmpty(results) || Array.contains(results, "temperror") ? null : false;
};

/**
 * What the mail server that had it last has found out about a mail of wsctl from a domain. It can write a note for each
 * method, and have a header of its own for SPF. What another one noted on the way does not count, as the mail may have
 * been changed since.
 */
export const examinationIn = (domain: string, headersOf: (name: string) => ReadonlyArray<string>): Examination => {
  const notes = [
    ...Array.map(headersOf("authentication-results"), noteIn),
    ...Array.map(Array.take(headersOf("received-spf"), 1), receivedIn),
  ];
  const { server } = Option.getOrElse(
    Array.findFirst(notes, ({ results }) => Array.isReadonlyArrayNonEmpty(results)),
    () => silent,
  );
  const own = Array.filter(notes, (note) => note.server === server);
  const of = (name: string) =>
    pipe(
      Array.map(own, ({ results }) => Array.filter(results, ({ method }) => method === name)),
      Array.findFirst(Array.isReadonlyArrayNonEmpty),
      Option.getOrElse((): ReadonlyArray<Result> => []),
      Array.flatMap(saidOf(domain)),
      held,
    );
  return {
    server,
    SPF: of("spf"),
    DKIM: of("dkim"),
    DMARC: of("dmarc"),
    signatures: Array.dedupeWith(
      Array.take(Array.flatMap(headersOf("dkim-signature"), signatureIn), mostSignatures),
      Equal.equals,
    ),
  };
};
