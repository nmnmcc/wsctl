/**
 * What the comments of the source say of the API: of each call beside its
 * declaration, and of each schema and its fields. So the words are where
 * whoever changes the code sees them, and no browser has to load them.
 */
import { Array, Effect, FileSystem, Option, Path, pipe, Record, String } from "effect";

const domain = new URL("../../domain/", import.meta.url);

/** A comment, or something that can stand behind one: a group, a call, an object, a field, or the fields of another object. */
const sought =
  /\/\*\*(?<comment>(?:(?!\*\/)[^])*)\*\/|HttpApiGroup\.make\("(?<group>\w+)"|HttpApiEndpoint\.(?<method>\w+)\(\s*"(?<call>\w+)",\s*"(?<path>[^"]*)"|^(?:export )?(?<kind>const|class) (?<object>\w+)|^(?<indent> {2}| {4})(?<field>\w+):|\.\.\.(?<spread>\w+)/gmu;

/** What stands between a comment and what it is about. */
const between = /^\s*(?:(?:export )?(?:const \w+ = |class \w+ extends ))?$/u;

/** What a comment says, on one line. An example in it is a program, and stands with the module alone. */
const saidIn = (comment: string): string =>
  pipe(comment, String.replace(/\*\*Example\*\*[^]*$/u, ""), String.replaceAll(/\s*\n\s*\*?\s*/g, " "), String.trim);

export type Words = Readonly<Record<string, string>>;

/** What is said of some fields: beside each, and where others were taken over, there. The last one counts. */
interface Said {
  readonly own: Words;
  /** The names of the objects whose fields it has as well. */
  readonly from: ReadonlyArray<string>;
}

const nothing: Said = { own: {}, from: [] };

interface Call {
  readonly module: string;
  /** The group that has it. There is none if several have the same call. */
  readonly group: string | null;
  readonly name: string;
  readonly method: string;
  /** Below the path of its group. */
  readonly path: string;
  readonly words: string;
  /** What is said of what its address can ask for. */
  readonly query: Said;
}

interface Remarks {
  readonly calls: ReadonlyArray<Call>;
  readonly groups: Readonly<Record<string, string>>;
  /** By the module and the name of a schema, such as `Mails.MailEntry`. */
  readonly schemas: Readonly<Record<string, string>>;
  /** What is said of its fields, by the same. */
  readonly fields: Readonly<Record<string, Said>>;
}

/** What stands between a brace and the one that closes it. */
const braced = (text: string): string => {
  let depth = 0;
  for (const { 0: brace, index } of String.matchAll(/[{}]/g)(text)) {
    depth += brace === "{" ? 1 : -1;
    if (depth === 0) return String.slice(1, index)(text);
  }
  return "";
};

/** What a call says beside its query: `query,` and `query: Filter` take over an object, and braces hold fields. */
const queryIn = (declaration: string): Said => {
  const found = /\bquery(?:: (?<object>\w+)|: (?=\{)|,)/u.exec(declaration);
  if (found === null) return nothing;
  const { object } = found.groups ?? {};
  if (object !== undefined) return { own: {}, from: [object] };
  if (String.endsWith(",")(found[0])) return { own: {}, from: ["query"] };
  const within = braced(String.slice(found.index + found[0].length)(declaration));
  return {
    own: Record.fromEntries(
      Array.map(
        Array.fromIterable(String.matchAll(/\/\*\*(?<comment>(?:(?!\*\/)[^])*)\*\/\s*(?<field>\w+)/gu)(within)),
        ({ groups: { comment = "", field = "" } = {} }) => [field, saidIn(comment)],
      ),
    ),
    from: Array.map(Array.fromIterable(String.matchAll(/\.\.\.(?<name>\w+)/gu)(within)), ([, name = ""]) => name),
  };
};

const remarksIn = (module: string, text: string): Remarks => {
  const calls = Array.empty<Call>();
  const groups: Record<string, string> = {};
  const schemas: Record<string, string> = {};
  const fields: Record<string, Said> = {};
  let said = { words: "", end: 0 };
  let head = "";
  let group: string | null = null;
  let within = { object: "", indent: "" };
  for (const { 0: token, groups: parts = {}, index = 0 } of String.matchAll(sought)(text)) {
    const { call, comment, field, indent, kind, method, object, path = "", spread } = parts;
    const words = between.test(String.slice(said.end, index)(text)) ? said.words : "";
    if (comment !== undefined) {
      said = { words: saidIn(comment), end: index + token.length };
      if (index === 0) head = said.words;
    } else if (parts["group"] !== undefined) {
      group = parts["group"];
      // What the file begins with holds for a group that says nothing of itself.
      groups[group] = words === "" ? head : words;
    } else if (call !== undefined && method !== undefined) {
      // The next call begins with a comment or with its own name.
      const [declaration] = String.split(/\n {4}(?:\/\*\*|HttpApiEndpoint)|\n {2}(?:\/\*\*|HttpApiEndpoint)/u)(
        String.slice(index)(text),
      );
      calls.push({ module, group, name: call, method, path, words, query: queryIn(declaration) });
    } else if (object !== undefined) {
      within = { object, indent: kind === "class" ? "    " : "  " };
      if (words !== "") schemas[`${module}.${object}`] = words;
    } else {
      const { from, own } = fields[`${module}.${within.object}`] ?? nothing;
      if (field !== undefined && indent === within.indent && words !== "") {
        fields[`${module}.${within.object}`] = { from, own: { ...own, [field]: words } };
      } else if (spread !== undefined) {
        fields[`${module}.${within.object}`] = { own, from: [...from, spread] };
      }
    }
  }
  return { calls, groups, schemas, fields };
};

/** The files of a directory of the domain, with the names of their modules. */
export const modulesIn = Effect.fnUntraced(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const at = yield* path.fromFileUrl(new URL(directory, domain));
  return Array.map(Array.filter(yield* fs.readDirectory(at), String.endsWith(".ts")), (name) => ({
    module: path.basename(name, ".ts"),
    file: path.join(at, name),
  }));
});

export const remarks = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const modules = [...(yield* modulesIn("./")), ...(yield* modulesIn("api/"))];
  const found = yield* Effect.forEach(
    modules,
    ({ file, module }) => Effect.map(fs.readFileString(file), (text) => remarksIn(module, text)),
    { concurrency: "unbounded" },
  );
  const together = <A>(part: (each: Remarks) => Readonly<Record<string, A>>): Readonly<Record<string, A>> =>
    Record.fromEntries(Array.flatMap(found, (each) => Record.toEntries(part(each))));
  const calls = Array.flatMap(found, (each) => each.calls);
  const fields = together((each) => each.fields);
  const places = Record.keys(fields);
  /** Where an object is that another module names, or its own. */
  const placeOf = (module: string, name: string) =>
    Array.findFirst(places, (place) => place === `${module}.${name}`).pipe(
      Option.orElse(() => Array.findFirst(places, String.endsWith(`.${name}`))),
    );
  /** The words for all fields of an object, also for those that it takes over. */
  const wordsOf = (module: string, { from, own }: Said, seen: ReadonlyArray<string> = []): Words => {
    const others = Array.map(from, (name) =>
      Option.match(placeOf(module, name), {
        onNone: () => ({}),
        onSome: (place) => {
          const [origin] = String.split(".")(place);
          return Array.contains(seen, place) ? {} : wordsOf(origin, fields[place] ?? nothing, [...seen, place]);
        },
      }),
    );
    return Array.reduce([...others, own], {}, (all: Words, some) => ({ ...all, ...some }));
  };
  const find = (group: string, call: Pick<Call, "method" | "name" | "path">): Option.Option<Call> =>
    Option.orElse(
      Array.findFirst(calls, (one) => one.group === group && one.name === call.name),
      () =>
        Array.findFirst(
          calls,
          (one) =>
            one.group === null &&
            one.name === call.name &&
            one.method === call.method &&
            String.endsWith(one.path)(call.path),
        ),
    );
  return {
    groups: together((each) => each.groups),
    schemas: together((each) => each.schemas),
    fields: Record.map(fields, (said, place) => wordsOf(String.split(".")(place)[0], said)),
    /** What is said of a call, by its group and what the whole contract says of it. */
    ofCall: (group: string, call: Pick<Call, "method" | "name" | "path">): string =>
      Option.match(find(group, call), { onNone: () => "", onSome: ({ words }) => words }),
    /** What is said of all that its address can ask for, there or at another call of its group, where it means the same. */
    ofQuery: (group: string, call: Pick<Call, "method" | "name" | "path">): Words => {
      const besides = Array.filter(calls, (one) => one.group === group);
      const said = [...besides, ...Option.toArray(find(group, call))];
      return Array.reduce(said, {}, (all: Words, { module, query }) => ({ ...all, ...wordsOf(module, query) }));
    },
  };
});
