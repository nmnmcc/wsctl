/**
 * What wsctl says by itself about another system that does not answer as it should. It is kept and logged as a sentence in
 * English, beside what other systems say in their own words, and whoever reads it has it in their language.
 */
import { Array, Option, pipe, Record, RegExp, String } from "effect";

/** The first one that fits is meant, so whichever says more stands before the others. */
export const sentences = {
  late: "There was no answer within {{seconds}} seconds.",
  brokeOff: "The answer broke off.",
  tooLong: "The answer is too long.",
  statusOfApi: "The API answered with status {{status}}.",
  status: "{{system}} answered with status {{status}}.",
  withoutType:
    "Expected {{form}} from an API and got an answer without a type with status {{status}}. Check the host name and the port, and what answers there.",
  otherForm:
    "Expected {{form}} from an API and got {{type}} with status {{status}}. Check the host name and the port, and what answers there.",
  undocumented:
    "The API did not answer as it is documented to. Check whether the version of the system is one that wsctl supports.",
  untrusted: "The server shows a certificate that is not trusted, with the SHA-256 fingerprint {{fingerprint}}.",
  disconnected: "The connection to {{host}} failed.",
  refuses: "{{host}} refuses the connection ({{code}}).",
  closes: "{{host}} has closed the connection ({{code}}).",
  notLookedUp: "{{host}} could not be looked up ({{code}}).",
  otherIssuer: "{{host}} shows a certificate from an issuer that is not known ({{code}}).",
  unknown: "{{host}} is not known ({{code}}).",
  outOfReach: "{{host}} cannot be reached ({{code}}).",
  silent: "{{host}} does not answer ({{code}}).",
  slow: "{{host}} does not answer in time ({{code}}).",
  expired: "{{host}} shows a certificate that has expired ({{code}}).",
  selfSigned: "{{host}} shows a certificate that it has signed itself ({{code}}).",
  otherName: "{{host}} shows a certificate for another name ({{code}}).",
  withoutTls: "{{host}} answers without TLS at this port ({{code}}).",
  notAsked: "{{host}} could not be asked ({{code}}).",
} as const;
export type Unanswered = keyof typeof sentences;

type PlacesIn<Text extends string> = Text extends `${string}{{${infer Place}}}${infer Rest}`
  ? Place | PlacesIn<Rest>
  : never;

const place = /\{\{(\w+)\}\}/gu;

const filled = (text: string, values: Readonly<Record<string, string>>): string =>
  Array.reduce(Record.toEntries(values), text, (said, [name, value]) =>
    Array.join(String.split(said, `{{${name}}}`), value),
  );

/** The sentence about what happened, as it is kept. */
export const unanswered = <Name extends Unanswered>(
  name: Name,
  ...[values]: [PlacesIn<(typeof sentences)[Name]>] extends [never]
    ? []
    : [values: Readonly<Record<PlacesIn<(typeof sentences)[Name]>, string>>]
): string => filled(sentences[name], values ?? {});

/** Splitting at the places leaves words and their names in turn. Words are taken as they are. */
const patternOf = (text: string): string =>
  pipe(
    String.split(text, place),
    Array.map((part, index) => (index % 2 === 0 ? RegExp.escape(part) : `(?<${part}>(?:(?!: ).)+)`)),
    Array.join(""),
  );

/** What stood before it says of what it is, such as the name of a package. No value has a colon with a space in it. */
const patterns = Record.map(sentences, (text) => new RegExp.RegExp(`^(?<before>.+: )?${patternOf(text)}$`, "u"));

/** The same in the words of a language, if it was wsctl who said it. */
export const inWords = (texts: Readonly<Record<Unanswered, string>>, detail: string): Option.Option<string> =>
  Array.findFirst(Record.toEntries(patterns), ([name, pattern]) =>
    Option.map(
      Option.fromNullOr(pattern.exec(detail)),
      ({ groups = {} }) => `${groups["before"] ?? ""}${filled(texts[name], groups)}`,
    ),
  );
