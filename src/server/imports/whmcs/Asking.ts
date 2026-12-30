/**
 * How a WHMCS is asked, by its public reference: each question is an action by its name, and what it lists comes in parts
 * and in several shapes.
 */
import { Array, Effect, Option, Record, Redacted, Stream, String } from "effect";
import { HttpClientRequest } from "effect/http";

import { exchange, Http, json } from "../../modules/Http.ts";
import { ModuleError, refused, unreachable } from "../../modules/ModuleError.ts";
import { Answer, type Entry, isEntry, text, within } from "../Answers.ts";

/** How somebody gets in: with a pair of API credentials, and with a key if the addresses that may ask are limited. */
export interface Access {
  /** Where the installation is, such as `https://billing.example.com`. */
  readonly address: URL;
  readonly identifier: string;
  readonly secret: Redacted.Redacted;
  readonly accessKey: Option.Option<Redacted.Redacted>;
}

/** Some answers have a name such as `domains[domain][0][id]` where others have one thing in another. */
const nested = (parts: ReadonlyArray<readonly [path: ReadonlyArray<string>, value: unknown]>): Entry =>
  Record.map(
    Array.groupBy(parts, ([[name = ""]]) => name),
    (own) => {
      const deeper = Array.filter(own, ([path]) => path.length > 1);
      return Array.isReadonlyArrayEmpty(deeper)
        ? Array.headNonEmpty(own)[1]
        : nested(Array.map(deeper, ([path, value]) => [Array.drop(path, 1), value] as const));
    },
  );

const unfolded = (answer: Entry): Entry =>
  nested(
    Array.map(Record.toEntries(answer), ([name, value]) => [
      String.split(/\]\[|\[/)(String.replace(/\]$/, "")(name)),
      value,
    ]),
  );

/** The entries of a list, such as those of `clients`, which are in its `client`. An empty list is an empty text. */
export const listIn = (answer: Entry, name: string): ReadonlyArray<Entry> => {
  const list = answer[name];
  const [inner] = isEntry(list) ? Record.values(list) : [];
  const held = Array.isArray(list) ? list : inner;
  const entries = Array.isArray(held) ? held : isEntry(held) ? Record.values(held) : [];
  return Array.filter(entries, isEntry);
};

/** Asks for one thing. */
export const asking = ({ accessKey, address, identifier, secret }: Access) =>
  Effect.fnUntraced(function* (action: string, given: Readonly<Record<string, string>> = {}) {
    const { verifying } = yield* Http;
    const url = within(address, "includes/api.php");
    const request = HttpClientRequest.post(url).pipe(
      HttpClientRequest.bodyUrlParams({
        ...given,
        identifier,
        secret: Redacted.value(secret),
        ...Option.match(accessKey, { onNone: () => ({}), onSome: (key) => ({ accesskey: Redacted.value(key) }) }),
        action,
        responsetype: "json",
      }),
    );
    const told = yield* exchange(verifying, request);
    const answer = unfolded(
      yield* Effect.mapError(
        json(Answer)(told),
        () =>
          new ModuleError({
            reason: "Unreachable",
            detail: `No WHMCS answers at ${url.href} (status ${told.status}).`,
          }),
      ),
    );
    if (text(answer, "result") === "success") return answer;
    return yield* refused(`${action}: ${text(answer, "message") || "It did not say why."}`);
  });

export type Ask = ReturnType<typeof asking>;

const atOnce = 250;

/**
 * All entries of a list that comes in parts, which can be smaller than was asked for. What is written there meanwhile
 * moves the parts, so in the end they are counted.
 */
export const listed = Effect.fnUntraced(function* (
  ask: Ask,
  action: string,
  name: string,
  given: Readonly<Record<string, string>> = {},
) {
  const part = Effect.fnUntraced(function* (start: number) {
    const answer = yield* ask(action, { ...given, limitstart: `${start}`, limitnum: `${atOnce}` });
    const entries = listIn(answer, name);
    const next = start + entries.length;
    const total = Number(text(answer, "totalresults") || Number.NaN);
    if (!Number.isSafeInteger(total)) return yield* unreachable(`${action} does not say how many there are.`);
    if (next < total && Array.isReadonlyArrayEmpty(entries)) {
      return yield* unreachable(`${action} says that there are ${total} and gives ${next}.`);
    }
    return [[{ entries, total }], next < total ? Option.some(next) : Option.none()] as const;
  });
  const parts = yield* Stream.runCollect(Stream.paginate(0, part));
  const own = new Map(
    Array.flatMap(parts, ({ entries }) => Array.map(entries, (entry) => [text(entry, "id"), entry] as const)),
  );
  return Array.some(parts, ({ total }) => total !== own.size)
    ? yield* unreachable(`What ${action} lists has changed meanwhile. Try again when nobody works there.`)
    : Array.fromIterable(own.values());
});
