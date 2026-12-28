/**
 * Two components of one kind in the same view are told apart by their keys alone. The key of the row around each of them does
 * not count, and the server leaves out all of a view in which it finds two that are alike. With a single row nobody sees that.
 */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, HashSet, Predicate, Record, String } from "effect";
import { parseAst } from "vite";

const root = `${import.meta.dirname}/../../src`;

/** A part of a source: a call, a name, a function and so on. */
interface Node {
  readonly type: string;
  readonly start: number;
  readonly [field: string]: unknown;
}
const isNode = (value: unknown): value is Node =>
  Predicate.hasProperty(value, "type") && Predicate.isString(value.type) && Predicate.hasProperty(value, "start");

const nodesIn = (value: unknown): ReadonlyArray<Node> => Array.filter(Array.ensure(value), isNode);
const nameOf = (value: unknown) => (isNode(value) && Predicate.isString(value["name"]) ? value["name"] : undefined);
const isOne = (names: ReadonlyArray<string>, value: unknown) => {
  const name = nameOf(value);
  return name !== undefined && Array.contains(names, name);
};

/** What a component draws on its own stands below it, where nothing of the view around it is. */
const isOfItsOwn = ({ key, type }: Node) => type === "Property" && isOne(["init", "update", "view"], key);

/** A part with all parts of it, or without those that something says `true` of. */
const all = (node: Node, isLeftOut: Predicate.Predicate<Node> = () => false): ReadonlyArray<Node> => [
  node,
  ...Array.flatMap(nodesIn(Array.flatMap(Record.values(node), Array.ensure<unknown>)), (part) =>
    isLeftOut(part) ? [] : all(part, isLeftOut),
  ),
];

/** What runs once for each row: the function that makes it of an entry, and the ones that draw the cells of a table. */
const rowsIn = (nodes: ReadonlyArray<Node>) =>
  Array.flatMap(nodes, (node) => {
    if (node.type === "Property" && isOne(["cell"], node["key"])) return nodesIn(node["value"]);
    if (node.type !== "CallExpression") return [];
    const [callee] = nodesIn(node["callee"]);
    return isOne(["flatMap", "map"], callee?.["property"]) ? nodesIn(node["arguments"]) : [];
  });

/** All that rows consist of, with what the functions that they call by their names draw. */
const drawnIn = (
  rows: ReadonlyArray<Node>,
  functions: ReadonlyArray<readonly [name: string, body: Node]>,
  known = HashSet.empty<string>(),
): ReadonlyArray<Node> => {
  const drawn = Array.flatMap(rows, (row) => all(row, isOfItsOwn));
  const mentioned = [
    ...rows,
    ...Array.flatMap(drawn, ({ arguments: given, callee, type }) =>
      type === "CallExpression" ? [...nodesIn(callee), ...nodesIn(given)] : [],
    ),
  ];
  const names = HashSet.fromIterable(Array.filter(Array.map(mentioned, nameOf), Predicate.isNotUndefined));
  const called = Array.filter(functions, ([name]) => HashSet.has(names, name) && !HashSet.has(known, name));
  return Array.isReadonlyArrayEmpty(called)
    ? drawn
    : [
        ...drawn,
        ...drawnIn(
          Array.map(called, ([, body]) => body),
          functions,
          HashSet.union(known, HashSet.fromIterable(Array.map(called, ([name]) => name))),
        ),
      ];
};

/** A component is given its props by that name, which nothing else is. */
const isWithoutKey = (node: Node) => {
  if (node.type !== "CallExpression") return false;
  const [, given] = nodesIn(node["arguments"]);
  const fields = nodesIn(given?.["properties"]);
  const has = (name: string) => Array.some(fields, ({ key }) => isOne([name], key));
  return given?.type === "ObjectExpression" && has("props") && !has("key");
};

layer(NodeServices.layer)("A component in a row", (it) => {
  it.effect("has a key of its own", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const looked = yield* Effect.forEach(
        Array.filter(yield* files.readDirectory(root, { recursive: true }), String.endsWith(".ts")),
        (file) =>
          Effect.map(files.readFileString(`${root}/${file}`), (source) => {
            const nodes = Array.flatMap(nodesIn(parseAst(source, { lang: "ts" }, file)), (program) => all(program));
            const functions = Array.flatMap(nodes, ({ id, init, type }) => {
              const name = nameOf(id);
              const [body] = nodesIn(init);
              return type === "VariableDeclarator" && name !== undefined && body?.type === "ArrowFunctionExpression"
                ? [[name, body] as const]
                : [];
            });
            const rows = rowsIn(nodes);
            const lines = Array.map(
              Array.filter(drawnIn(rows, functions), isWithoutKey),
              ({ start }) => `${file}:${String.split(String.takeLeft(start)(source), "\n").length}`,
            );
            return { rows: rows.length, lines: Array.dedupe(lines) };
          }),
      );
      assert.isAbove(
        Array.reduce(looked, 0, (sum, { rows }) => sum + rows),
        1000,
      );
      assert.deepStrictEqual(
        Array.flatMap(looked, ({ lines }) => lines),
        [],
      );
    }),
  );
});
