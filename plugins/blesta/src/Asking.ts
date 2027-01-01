import { Answers, Failure, Http, Setting } from "@nmnmcc/wsctl/plugin";
/**
 * How a Blesta is asked, by its public reference: each question is a method of one of its models, with the names of its
 * parameters. Only those are called that tell something.
 */
import { Array, Effect, Option, Record, Redacted, Stream, String } from "effect";
import { HttpClientRequest } from "effect/http";

const { Answer, isEntry, isYes, text, within } = Answers;

/** How somebody gets in: with the user and the key of an API credential, and for which company if there are several. */
export const settings = Setting.Struct({
  address: Setting.Address,
  identifier: Setting.Line,
  secret: Setting.Secret,
  company: Setting.OptionalLine,
});
export type Access = typeof settings.Type;

type Given = Readonly<Record<string, string>>;

/** Asks for one thing. What is not there is `false`. */
export const asking = ({ address, identifier, secret }: Access) =>
  Effect.fnUntraced(function* (method: string, given: Given = {}) {
    const { verifying } = yield* Http.Http;
    const url = within(address, `api/${method}.json`);
    const request = HttpClientRequest.get(url).pipe(
      HttpClientRequest.setUrlParams(given),
      HttpClientRequest.setHeaders({ "blesta-api-user": identifier, "blesta-api-key": Redacted.value(secret) }),
    );
    const told = yield* Http.exchange(verifying, request);
    const answer = yield* Effect.catch(Http.json(Answer)(told), () =>
      Failure.unreachable(`No Blesta answers at ${url.href} (status ${told.status}).`),
    );
    return Http.isSuccess(told) && "response" in answer
      ? answer["response"]
      : yield* Failure.refused(`${method}: ${text(answer, "message") || "It did not say why."}`);
  });

export type Ask = ReturnType<typeof asking>;

/** What a list has. One without entries can be `false`, and one from which something was taken has names for its places. */
export const listIn = (said: unknown): ReadonlyArray<Answers.Entry> =>
  Array.filter(Array.isArray(said) ? said : isEntry(said) ? Record.values(said) : [], isEntry);

export const entryIn = (said: unknown): Answers.Entry => (isEntry(said) ? said : {});

/** What is said by itself, such as an amount or a day. */
export const wordIn = (said: unknown): string => text({ said }, "said");

/** What is kept as names with values, which are a list in some answers and the names of one thing in others. */
export const pairsIn = (said: unknown): Answers.Entry =>
  Array.isArray(said)
    ? Record.fromEntries(Array.map(listIn(said), (pair) => [text(pair, "key"), pair["value"]] as const))
    : entryIn(said);

/** Times are those of UTC there. */
export const momentIn = (entry: Answers.Entry, name: string): string => {
  const moment = text(entry, name);
  if (String.startsWith("0000")(moment)) return "";
  return /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(moment) ? `${String.replace(" ", "T")(moment)}Z` : moment;
};

/**
 * All entries of a list that comes in parts, of which nobody says how large they are. What is written there meanwhile moves
 * the parts, so they are counted.
 */
export const listed = Effect.fnUntraced(function* (ask: Ask, model: string, given: Given) {
  const total = Number(wordIn(yield* ask(`${model}/getListCount`, given)) || Number.NaN);
  const part = Effect.fnUntraced(function* ({ page, own }: { page: number; own: ReadonlyMap<string, Answers.Entry> }) {
    const entries = own.size < total ? listIn(yield* ask(`${model}/getList`, { ...given, page: `${page}` })) : [];
    const all = new Map([...own, ...Array.map(entries, (entry) => [text(entry, "id"), entry] as const)]);
    return [[all], all.size > own.size ? Option.some({ page: page + 1, own: all }) : Option.none()] as const;
  });
  const first = { page: 1, own: new Map<string, Answers.Entry>() };
  const all = Option.getOrElse(yield* Stream.runLast(Stream.paginate(first, part)), () => first.own);
  return all.size === total
    ? Array.fromIterable(all.values())
    : yield* Failure.unreachable(
        `What ${model}/getList lists has changed meanwhile. Try again when nobody works there.`,
      );
});

/** The company that is meant. Who has only one need not say so. */
export const companyOf = Effect.fnUntraced(function* (ask: Ask, { company }: Access) {
  const all = listIn(yield* ask("companies/getAll"));
  const [only, ...others] = company === "" ? all : Array.filter(all, (one) => text(one, "name") === company);
  if (only !== undefined && Array.isReadonlyArrayEmpty(others)) return text(only, "id");
  const names = Array.join(
    Array.filter(
      Array.map(all, (one) => text(one, "name")),
      String.isNonEmpty,
    ),
    ", ",
  );
  return yield* Failure.refused(`companies/getAll: There are ${names || "none"}. Say with company which one is meant.`);
});

/** Whether the company uses a plugin, without which its models are not there. */
export const hasPlugin = (ask: Ask, company: string, dir: string) =>
  Effect.map(ask("plugin_manager/isInstalled", { dir, company_id: company }), (said) => isYes({ said }, "said"));
