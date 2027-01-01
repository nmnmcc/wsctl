import { Answers, Failure, Http, Setting } from "@nmnmcc/wsctl/plugin";
/**
 * How a WHMCS is asked, by its public reference: each question is an action by its name, and what it lists comes in parts
 * and in several shapes.
 */
import { Array, Effect, Option, Predicate, Record, Redacted, Stream, String } from "effect";
import { HttpClientRequest } from "effect/http";

const { Answer, isEntry, text, within } = Answers;

/** How somebody gets in: with a pair of API credentials, and with a key if the addresses that may ask are limited. */
export const settings = Setting.Struct({
  address: Setting.Address,
  identifier: Setting.Line,
  secret: Setting.Secret,
  accessKey: Setting.OptionalSecret,
});
export type Access = typeof settings.Type;

/** Some answers have a name such as `domains[domain][0][id]` where others have one thing in another. */
const nested = (parts: ReadonlyArray<readonly [path: ReadonlyArray<string>, value: unknown]>): Answers.Entry =>
  Record.map(
    Array.groupBy(parts, ([[name = ""]]) => name),
    (own) => {
      const deeper = Array.filter(own, ([path]) => path.length > 1);
      return Array.isReadonlyArrayEmpty(deeper)
        ? Array.headNonEmpty(own)[1]
        : nested(Array.map(deeper, ([path, value]) => [Array.drop(path, 1), value] as const));
    },
  );

const unfolded = (answer: Answers.Entry): Answers.Entry =>
  nested(
    Array.map(Record.toEntries(answer), ([name, value]) => [
      String.split(/\]\[|\[/)(String.replace(/\]$/, "")(name)),
      value,
    ]),
  );

/** What a list holds, such as that of `clients`, which is in its `client`. An empty list is an empty text. */
const heldIn = (answer: Answers.Entry, name: string): ReadonlyArray<unknown> => {
  const list = answer[name];
  const [inner] = isEntry(list) ? Record.values(list) : [];
  const held = Array.isArray(list) ? list : inner;
  return Array.isArray(held) ? held : isEntry(held) ? Record.values(held) : [];
};

export const listIn = (answer: Answers.Entry, name: string): ReadonlyArray<Answers.Entry> =>
  Array.filter(heldIn(answer, name), isEntry);

/** The words of a list that has nothing else. */
export const wordsIn = (answer: Answers.Entry, name: string): ReadonlyArray<string> =>
  Array.filter(heldIn(answer, name), Predicate.isString);

/** Asks for one thing. */
export const asking = ({ accessKey, address, identifier, secret }: Access) =>
  Effect.fnUntraced(function* (action: string, given: Readonly<Record<string, string>> = {}) {
    const { verifying } = yield* Http.Http;
    const url = within(address, "includes/api.php");
    const request = HttpClientRequest.post(url).pipe(
      HttpClientRequest.bodyUrlParams({
        ...given,
        identifier,
        secret: Redacted.value(secret),
        ...(accessKey === undefined ? {} : { accesskey: Redacted.value(accessKey) }),
        action,
        responsetype: "json",
      }),
    );
    const told = yield* Http.exchange(verifying, request);
    const answer = unfolded(
      yield* Effect.mapError(
        Http.json(Answer)(told),
        () =>
          new Failure.ModuleError({
            reason: "Unreachable",
            detail: `No WHMCS answers at ${url.href} (status ${told.status}).`,
          }),
      ),
    );
    if (text(answer, "result") === "success") return answer;
    return yield* Failure.refused(`${action}: ${text(answer, "message") || "It did not say why."}`);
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
    if (!Number.isSafeInteger(total)) return yield* Failure.unreachable(`${action} does not say how many there are.`);
    if (next < total && Array.isReadonlyArrayEmpty(entries)) {
      return yield* Failure.unreachable(`${action} says that there are ${total} and gives ${next}.`);
    }
    return [[{ entries, total }], next < total ? Option.some(next) : Option.none()] as const;
  });
  const parts = yield* Stream.runCollect(Stream.paginate(0, part));
  const own = new Map(
    Array.flatMap(parts, ({ entries }) => Array.map(entries, (entry) => [text(entry, "id"), entry] as const)),
  );
  return Array.some(parts, ({ total }) => total !== own.size)
    ? yield* Failure.unreachable(`What ${action} lists has changed meanwhile. Try again when nobody works there.`)
    : Array.fromIterable(own.values());
});
