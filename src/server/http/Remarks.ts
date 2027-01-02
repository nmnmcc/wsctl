/**
 * What the comments of the source say of the API: of each call beside its
 * declaration, and of each schema and its fields. So the words are where
 * whoever changes the code sees them, and no browser has to load them.
 */
import { Array, Effect, FileSystem, Option, Path, pipe, Record, String } from "effect";

const domain = new URL("../../domain/", import.meta.url);

/**
 * A comment, or something that can stand behind one: a group, a call, an object, a field with what it is made from, one of
 * several that are told apart by a tag, or the fields of another object. A type says nothing of any.
 */
const sought =
  /\/\*\*(?<comment>(?:(?!\*\/)[^])*)\*\/|HttpApiGroup\.make\("(?<group>\w+)"|HttpApiEndpoint\.(?<method>\w+)\(\s*"(?<call>\w+)",\s*"(?<path>[^"]*)"|^(?:export )?(?:(?:const|class) (?<object>\w+)|(?<type>type|interface) )|^ +(?<field>\w+):(?=(?<like>[^\n{]*))|Schema\.TaggedStruct\("(?<tag>\w+)"|(?:\.\.\.|Schema\.Struct\(|Struct\.(?:map|pick|omit)\(\s*)(?!Struct\.)(?<spread>\w+)|(?<mapped>\w+)\.mapFields\(/gmu;

/** An object that a field is made from, such as `Line` in `Schema.Array(Line)`, or the one field of it that is the same. */
const sources = /(?<![.\w"])(?<name>[A-Z]\w*)(?:\.fields\.(?<of>\w+))?/gu;

/** What stands between a comment and what it is about. */
const between = /^\s*(?:(?:export )?(?:const \w+ = |class \w+ extends ))?$/u;

/** What a comment says, on one line. An example in it is a program, and stands with the module alone. */
const saidIn = (comment: string): string =>
  pipe(comment, String.replace(/\*\*Example\*\*[^]*$/u, ""), String.replaceAll(/\s*\n\s*\*?\s*/g, " "), String.trim);

export type Words = Readonly<Record<string, string>>;

/** What is said of the fields of something, of what is in them, and of the alternatives that a tag tells apart. */
export interface Comments {
  readonly of: (name: string) => string | undefined;
  /** What is said within a field. */
  readonly within: (name: string) => Comments;
  /** What is said of what has a tag, and of what all alternatives have. */
  readonly tagged: (tag: string | undefined) => Comments;
}

/** The first place where something is said of a name counts. */
const commentsIn = (look: (field: string) => Option.Option<string>, places: ReadonlyArray<string>): Comments => ({
  of: (name) => Option.getOrUndefined(Array.findFirst(places, (place) => look(`${place}${name}`))),
  within: (name) =>
    commentsIn(
      look,
      Array.map(places, (place) => `${place}${name}.`),
    ),
  tagged: (tag) =>
    tag === undefined
      ? commentsIn(look, places)
      : commentsIn(look, [...Array.map(places, (place) => `${place}${tag}.`), ...places]),
});

/** Where nothing is said. */
export const silent = commentsIn(Option.none, []);

/** What something is in, such as a field, and how far its line is from the margin. What is in that is further from it. */
interface Level {
  readonly name: string;
  readonly indent: number;
}

/** What an object has from another: the field that `of` names, or all of them if it names none. */
interface Taken {
  readonly name: string;
  readonly of: string;
  /** Where it has that, or what stands before the names of all. */
  readonly at: string;
}

/**
 * What is said of some fields, by where they are, such as `address.city`, or `state.Closed.at` in what has the tag `Closed`:
 * beside each, and where others were taken over, there. The last one counts.
 */
interface Said {
  readonly own: Words;
  readonly from: ReadonlyArray<Taken>;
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
  /** What it is declared in, by whose fields is known what is said of those that it takes and answers. */
  readonly within: string;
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
  if (object !== undefined) return { own: {}, from: [{ name: object, of: "", at: "" }] };
  if (String.endsWith(",")(found[0])) return { own: {}, from: [{ name: "query", of: "", at: "" }] };
  const within = braced(String.slice(found.index + found[0].length)(declaration));
  return {
    own: Record.fromEntries(
      Array.map(
        Array.fromIterable(String.matchAll(/\/\*\*(?<comment>(?:(?!\*\/)[^])*)\*\/\s*(?<field>\w+)/gu)(within)),
        ({ groups: { comment = "", field = "" } = {} }) => [field, saidIn(comment)],
      ),
    ),
    from: Array.map(Array.fromIterable(String.matchAll(/\.\.\.(?<name>\w+)/gu)(within)), ([, name = ""]) => ({
      name,
      of: "",
      at: "",
    })),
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
  let within = "";
  let levels: ReadonlyArray<Level> = [];
  /** Notes what is said of a field, or from where it has its words. */
  const note = ({ from = [], own = {} }: Partial<Said>) => {
    const before = fields[within] ?? nothing;
    fields[within] = { own: { ...before.own, ...own }, from: [...before.from, ...from] };
  };
  for (const { 0: token, groups: parts = {}, index = 0 } of String.matchAll(sought)(text)) {
    const { call, comment, field, like = "", mapped, method, object, path = "", spread, tag, type } = parts;
    const words = between.test(String.slice(said.end, index)(text)) ? said.words : "";
    const line = Option.match(String.lastIndexOf("\n")(String.slice(0, index)(text)), {
      onNone: () => 0,
      onSome: (end) => end + 1,
    });
    const indent = Option.getOrElse(String.search(/\S/u)(String.slice(line)(text)), () => 0);
    const isFirst = line + indent >= index;
    /** Where something is that stands here: in all that is nearer to the margin, and in what its own line has before it. */
    const around = Array.filter(levels, (level) => level.indent < indent || (!isFirst && level.indent === indent));
    const at = (name: string) => Array.join([...Array.map(around, (level) => level.name), name], ".");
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
      calls.push({ module, group, name: call, method, path, words, within, query: queryIn(declaration) });
      levels = [{ name: call, indent }];
    } else if (object !== undefined) {
      within = `${module}.${object}`;
      levels = [];
      if (words !== "") schemas[within] = words;
    } else if (type !== undefined) {
      within = "";
      levels = [];
    } else if (spread !== undefined || mapped !== undefined) {
      note({ from: [{ name: spread ?? mapped ?? "", of: "", at: at("") }] });
    } else {
      const name = field ?? tag ?? "";
      if (words !== "") note({ own: { [at(name)]: words } });
      note({
        from: Array.map(
          Array.fromIterable(String.matchAll(sources)(like)),
          ({ groups: { name: source = "", of = "" } = {} }) => ({
            name: source,
            of,
            at: of === "" ? `${at(name)}.` : at(name),
          }),
        ),
      });
      levels = [...around, { name, indent }];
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
  const places = Array.groupBy(Record.keys(fields), (place) => String.split(".")(place)[1] ?? "");
  /** Where an object is that a module names: its own, or that of another. */
  const placeOf = (module: string, name: string): string | undefined => {
    const all = places[name] ?? [];
    return Array.contains(all, `${module}.${name}`) ? `${module}.${name}` : all[0];
  };
  /** What is said of a field, there or where it was taken over from. */
  const look = (
    module: string,
    { from, own }: Said,
    field: string,
    seen: ReadonlyArray<string>,
  ): Option.Option<string> =>
    Option.orElse(Option.fromUndefinedOr(own[field]), () =>
      Array.findLast(from, ({ at, name, of }) => {
        const isThere = of === "" ? String.startsWith(at)(field) : field === at || String.startsWith(`${at}.`)(field);
        if (!isThere) return Option.none();
        const place = placeOf(module, name);
        if (place === undefined || Array.contains(seen, place)) return Option.none();
        const [origin] = String.split(".")(place);
        return look(origin, fields[place] ?? nothing, `${of}${String.slice(at.length)(field)}`, [...seen, place]);
      }),
    );
  const commentsAt = (place: string, within: ReadonlyArray<string>) =>
    commentsIn((field) => look(String.split(".")(place)[0], fields[place] ?? nothing, field, [place]), within);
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
    /** What is said of the fields of a schema. */
    fieldsOf: (schema: string): Comments => commentsAt(schema, [""]),
    /** What is said of a call, by its group and what the whole contract says of it. */
    ofCall: (group: string, call: Pick<Call, "method" | "name" | "path">): string =>
      Option.match(find(group, call), { onNone: () => "", onSome: ({ words }) => words }),
    /** What is said of the fields that a call declares itself, in what it takes or answers. */
    ofBody: (group: string, call: Pick<Call, "method" | "name" | "path">, body: "payload" | "success"): Comments =>
      Option.match(find(group, call), {
        onNone: () => silent,
        onSome: ({ within }) => commentsAt(within, [`${call.name}.${body}.`]),
      }),
    /** What is said of all that its address can ask for, there or at another call of its group, where it means the same. */
    ofQuery:
      (group: string, call: Pick<Call, "method" | "name" | "path">) =>
      (name: string): string | undefined => {
        const besides = Array.filter(calls, (one) => one.group === group);
        return Option.getOrUndefined(
          Array.findLast([...besides, ...Option.toArray(find(group, call))], ({ module, query }) =>
            look(module, query, name, []),
          ),
        );
      },
  };
});
