/**
 * The addresses that pages had in another system, and where they lead here. They stand in mails, in bookmarks and in
 * search engines long after everything has moved.
 */
import { Array, Option, Order, pipe, RegExp, Schema, String } from "effect";

import { expects, fitting } from "./Problem.ts";
import { PageAddress } from "./Text.ts";

/** What came from the other system and has a page here. */
export const AddressedKind = Schema.Literals([
  "products",
  "categories",
  "articles",
  "announcements",
  "downloads",
  "affiliates",
  "services",
  "domains",
  "invoices",
  "quotes",
  "tickets",
]);
export type AddressedKind = typeof AddressedKind.Type;

/** What is found by its number, its name or its short name as well, as it is the same in both systems. */
const named: ReadonlyArray<AddressedKind> = [
  "products",
  "articles",
  "affiliates",
  "domains",
  "invoices",
  "quotes",
  "tickets",
];

const slot = /\{(id|name)\}/gu;

/**
 * An address as the other system wrote it, without the name of the host: `/viewinvoice.php?id={id}`. `{id}` stands for the
 * ID there, `{name}` for the number, the name or the short name that is the same here, and `*` for anything between two
 * slashes, or for all the rest behind the last one. What stands behind `?` has to be there, in any order, and whatever
 * else is there says nothing. The folder in which the other system was need not be named.
 */
export const FormerPath = Schema.String.check(
  Schema.isMaxLength(300),
  Schema.makeFilter(
    (text) => /^\/(?!.*\*[^/]*\*)[^\s#\\]+$/u.test(text) && !/[{}]/u.test(String.replace(slot, "")(text)),
    expects("former_address"),
  ),
);

const slotsIn = (from: string) => Array.fromIterable(String.matchAll(slot)(from));

/** Where an address leads. */
export const FormerTarget = Schema.TaggedUnion({
  /** To what came from there, once it is known which of them is meant. */
  Record: { kind: AddressedKind },
  /** Always to the same page: one here by its path, such as `/store`, or one anywhere on the web. */
  Page: { page: PageAddress },
});
export type FormerTarget = typeof FormerTarget.Type;

/** Whether an address says which record it is about, once and in a way in which one of its kind is found. */
export const isComplete = fitting<{ readonly from: string; readonly to: FormerTarget }>(
  "from",
  "former_record",
  ({ from, to }) => {
    const [first, ...others] = slotsIn(from);
    if (Array.isReadonlyArrayNonEmpty(others)) return false;
    return to._tag === "Page" || (first !== undefined && (first[1] === "id" || Array.contains(named, to.kind)));
  },
);

/** An address of the other system, and where it leads. */
export const FormerAddress = Schema.Struct({ from: FormerPath, to: FormerTarget }).check(isComplete);
export type FormerAddress = typeof FormerAddress.Type;

/** What an address says of the record that it is about. */
export type Asked = { readonly id: string } | { readonly name: string };

const parts: Readonly<Record<string, string>> = {
  "{id}": "(?<id>[^/]{1,200})",
  "{name}": "(?<name>[^/]{1,255})",
  "/*": "(?:/.*)?",
  "*": "[^/]*",
};

/** What a part of an address has to look like. */
const looksOf = (written: string): string =>
  pipe(
    String.split(written, /(\{id\}|\{name\}|\/\*$|\*)/u),
    Array.map((part) => parts[part] ?? RegExp.escape(part)),
    Array.join(""),
  );

const split = (from: string) => {
  const [path, ...query] = String.split(from, "?");
  return { path, query: new URLSearchParams(Array.join(query, "?")) };
};

const met = (looks: string, text: string | null) =>
  Option.fromNullOr(text === null ? null : new RegExp.RegExp(looks, "u").exec(text));

/** What an address of the other system says, if it is one of these. */
const readAs = (from: string, { pathname, searchParams }: URL): Option.Option<Asked | null> => {
  const { path, query } = split(from);
  const asked = Option.getOrElse(Option.liftThrowable(decodeURIComponent)(pathname), () => pathname);
  return pipe(
    Option.all([
      met(`^.*${looksOf(path)}/?$`, asked),
      ...Array.map(Array.fromIterable(query), ([name, value]) => met(`^${looksOf(value)}$`, searchParams.get(name))),
    ]),
    Option.map((found) => {
      const [id] = Array.flatMapNullishOr(found, ({ groups }) => groups?.["id"]);
      const [name] = Array.flatMapNullishOr(found, ({ groups }) => groups?.["name"]);
      return id !== undefined ? { id } : name !== undefined ? { name } : null;
    }),
  );
};

const byLength = Order.mapInput(
  Order.Number,
  ({ address }: { readonly address: FormerAddress }) => address.from.length,
);

/** Some systems write the path behind the question mark: `/index.php?/cart/hosting/&id=5`. */
const inPath = (asked: URL): URL =>
  String.startsWith("?/")(asked.search)
    ? new URL(
        `${String.replace(/\/$/u, "")(asked.pathname)}${pipe(asked.search, String.slice(1), String.replace("&", "?"))}`,
        asked,
      )
    : asked;

/** What a browser may send that is looked at here. No address of a system is longer. */
const longest = 2000;

/**
 * Those of the addresses that say the most about what a browser has asked for, each with what it says of the record. There
 * are several where two systems had the same addresses.
 */
export const leading = <A extends FormerAddress>(all: ReadonlyArray<A>, asked: URL) => {
  if (asked.href.length > longest) return [];
  const sought = inPath(asked);
  const found = Array.flatMap(all, (address) =>
    Option.match(readAs(address.from, sought), {
      onNone: () => [],
      onSome: (record) => [{ address, record }],
    }),
  );
  if (!Array.isReadonlyArrayNonEmpty(found)) return [];
  const { address: most } = Array.max(found, byLength);
  return Array.filter(found, ({ address }) => address.from.length === most.from.length);
};
