import { Answers, Failure, Http, Setting } from "@nmnmcc/wsctl/plugin";
/**
 * How a Clientexec is asked, by the public reference of version 3 of its API: what it lists comes in parts, and days are
 * written as somebody has set it there.
 */
import { Array, BigDecimal, Effect, Option, Redacted, Schema, Stream, String } from "effect";
import { HttpClientRequest } from "effect/http";

const { Answer, entriesIn, isEntry, partsOf, text, within } = Answers;

/** How somebody gets in: with an API key. */
export const settings = Setting.Struct({ address: Setting.Address, key: Setting.Secret });
export type Access = typeof settings.Type;

const Said = Schema.Struct({
  success: Schema.Boolean,
  data: Schema.optionalKey(Schema.Unknown),
  meta: Schema.optionalKey(Answer),
  error: Schema.optionalKey(Answer),
});

type Given = Readonly<Record<string, string>>;

/** Asks for one thing. An installation that the maker hosts answers only so often in a minute. */
export const asking = ({ address, key }: Access) =>
  Effect.fnUntraced(function* (path: string, given: Given = {}) {
    const { verifying } = yield* Http.Http;
    const url = within(address, `api/v3/${path}`);
    const request = HttpClientRequest.get(url).pipe(
      HttpClientRequest.setUrlParams(given),
      HttpClientRequest.setHeader("x-api-key", Redacted.value(key)),
    );
    const told = yield* Http.patiently(verifying, request);
    const answer = yield* Effect.catch(Http.json(Said)(told), () =>
      Failure.unreachable(`No Clientexec with version 3 of the API answers at ${url.href} (status ${told.status}).`),
    );
    return answer.success
      ? answer
      : yield* Failure.refused(`${path}: ${text(answer.error ?? {}, "message") || "It did not say why."}`);
  });

export type Ask = ReturnType<typeof asking>;

/** One thing with all that is told of it. */
export const one = (ask: Ask, path: string): Effect.Effect<Answers.Entry, Failure.ModuleError, Http.Http> =>
  Effect.map(ask(path), ({ data }) => (isEntry(data) ? data : {}));

const Meta = Schema.Struct({ total: Schema.Int, total_pages: Schema.Int });
const metaIn = Schema.decodeUnknownOption(Meta);

const atOnce = "100";

/** What is told of a ticket goes by another name there. */
const nameOf = (entry: Answers.Entry) => text(entry, "id") || text(entry, "log_id");

/**
 * All entries of a list. Most come in parts, which move with what is written there meanwhile, so they are counted. Some come
 * as a whole, with how many there are beside them.
 */
export const listed = Effect.fnUntraced(function* (ask: Ask, path: string, given: Given = {}) {
  const part = Effect.fnUntraced(function* (page: number) {
    const { data, meta } = yield* ask(path, { ...given, page: `${page}`, per_page: atOnce });
    const entries = isEntry(data) ? partsOf(data, "data") : entriesIn(data);
    const { total, total_pages: pages } = Option.getOrElse(metaIn(meta), () => ({
      total: entries.length,
      total_pages: 1,
    }));
    return [[{ entries, total }], page < pages ? Option.some(page + 1) : Option.none()] as const;
  });
  const parts = yield* Stream.runCollect(Stream.paginate(1, part));
  const own = new Map(
    Array.flatMap(parts, ({ entries }) => Array.map(entries, (entry) => [nameOf(entry), entry] as const)),
  );
  return Array.some(parts, ({ total }) => total !== own.size)
    ? yield* Failure.unreachable(`What ${path} lists has changed meanwhile. Try again when nobody works there.`)
    : Array.fromIterable(own.values());
});

/** In which order the numbers of a day stand. */
type Order = "dmy" | "mdy" | "ymd";

const numbersIn = (written: string) => {
  const [, first = "", second = "", third = ""] = /^(\d{1,4})\D(\d{1,2})\D(\d{1,4})/.exec(written) ?? [];
  return third === "" ? Option.none() : Option.some({ first, second, third });
};

const two = String.padStart(2, "0");

/** A day as the files have it. What cannot be read stays, and is found by the check. */
export const dayBy =
  (order: Order) =>
  (entry: Answers.Entry, name: string): string =>
    Option.match(numbersIn(text(entry, name)), {
      onNone: () => text(entry, name),
      onSome: ({ first, second, third }) => {
        if (order === "ymd") return `${first}-${two(second)}-${two(third)}`;
        const [month, day] = order === "mdy" ? [first, second] : [second, first];
        return `${third}-${two(month)}-${two(day)}`;
      },
    });
export type DayOf = ReturnType<typeof dayBy>;

/** What a day says of the order of its numbers by itself. */
const orderIn = (written: string): Option.Option<Order> =>
  Option.flatMap(numbersIn(written), ({ first, second }) => {
    if (first.length === 4) return Option.some("ymd");
    if (Number(first) > 12) return Option.some("dmy");
    return Number(second) > 12 ? Option.some("mdy") : Option.none();
  });

/**
 * Finds out how days are written there, which nobody tells. If none of the invoices says it by a day after the twelfth, the
 * other side is asked for what was made on the day that one of them would be.
 */
export const daysOf = Effect.fnUntraced(function* (ask: Ask, invoices: ReadonlyArray<Answers.Entry>) {
  const made = (invoice: Answers.Entry) => text(invoice, "date_created");
  const clear = Array.head(Array.getSomes(Array.map(invoices, (invoice) => orderIn(made(invoice)))));
  if (Option.isSome(clear)) return dayBy(clear.value);
  const invoice = Array.findFirst(invoices, (each) => Option.isSome(numbersIn(made(each))));
  if (Option.isNone(invoice)) return dayBy("ymd");
  const day = dayBy("mdy")(invoice.value, "date_created");
  const found = yield* listed(ask, "invoices", {
    customerid: text(invoice.value, "client_id"),
    filterbydate: "datecreated",
    startdate: day,
    enddate: day,
  });
  return dayBy(Array.some(found, (each) => text(each, "id") === text(invoice.value, "id")) ? "mdy" : "dmy");
});

/** An amount that is written for people, such as `&euro;1.234,50`, by how many decimals its currency has. */
export const amountShown = (written: string, decimals: number): string => {
  const digits = String.replaceAll(/<[^>]*>|&#?\w+;|\D/g, "")(written);
  const amount = digits === "" ? null : BigDecimal.make(BigInt(digits), decimals);
  return amount === null ? "" : BigDecimal.format(String.includes("-")(written) ? BigDecimal.negate(amount) : amount);
};
