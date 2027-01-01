/**
 * How CentralNic is told commands and answers them. Both are lines of names and
 * values with `=` between them. What it knows of several things comes as
 * `property[domain][0]`, with the number of the thing.
 */
import { Failure } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, pipe, Predicate, Record, Redacted, Schema, String } from "effect";

/** What a command is told, by names in capitals. Nothing is told of what is not given. */
export type Parameters = Readonly<Record<string, string | number | Redacted.Redacted | undefined>>;

const textOf = (value: string | number | Redacted.Redacted): string =>
  Redacted.isRedacted(value) ? Redacted.value(value) : `${value}`;

/** A command in lines. A line that someone has in a value would be another parameter, so there are none. */
export const written = (command: string, parameters: Parameters): string =>
  pipe(
    Record.toEntries(Record.filter(Record.remove(parameters, "COMMAND"), Predicate.isNotUndefined)),
    Array.map(([name, value]) => `${name}=${String.replaceAll(/[\p{Cc}\u2028\u2029]+/gu, " ")(textOf(value))}`),
    Array.prepend(`COMMAND=${command}`),
    Array.join("\n"),
  );

/** Takes the secrets of a command out of what is said of it. */
export const withoutSecrets = (parameters: Parameters) => (text: string) =>
  Array.reduce(Record.values(parameters), text, (said, value) =>
    value !== undefined && Redacted.isRedacted(value) && textOf(value) !== ""
      ? String.replaceAll(textOf(value), "…")(said)
      : said,
  );

/** Several things as `NAMESERVER0`, `NAMESERVER1` and so on. */
export const numbered = (name: string, values: ReadonlyArray<string>): Parameters =>
  Record.fromEntries(Array.map(values, (value, index) => [`${name}${index}`, value] as const));

/** What is known of one thing, by names in small letters without spaces. */
type Row = Readonly<Record<string, string>>;

export interface Told {
  /** Tells what became of the command. */
  readonly code: string;
  readonly description: string;
  /** What belongs to one thing only is in the first. */
  readonly rows: ReadonlyArray<Row>;
}

/** The names of properties are written in several ways, such as `PAIDUNTIL_DATE` and `paid until date`. */
const plain = (name: string): string => pipe(String.toLowerCase(name), String.replaceAll(/[\s_]/g, ""));

const isProperty = /^property\[(.+?)\]\[(\d+)\]\s*=\s*(.*?)\s*$/i;

/** Reads an answer. None that has no code makes sense. */
export const read = (text: string): Option.Option<Told> => {
  const lines = String.split(/\r?\n/)(text);
  const said = (name: string) =>
    Array.findFirst(lines, (line) =>
      Option.map(String.match(new RegExp(`^${name}\\s*=\\s*(.*?)\\s*$`, "i"))(line), ([, value = ""]) => value),
    );
  const properties = Array.getSomes(
    Array.map(lines, (line) =>
      pipe(
        String.match(isProperty)(line),
        Option.map(([, name = "", index = "", value = ""]) => ({ name: plain(name), index, value })),
        Option.filter(({ value }) => value !== ""),
      ),
    ),
  );
  return Option.map(
    Option.filter(said("code"), Schema.is(Schema.String.check(Schema.isPattern(/^\d{3}$/)))),
    (code) => ({
      code,
      description: Option.getOrElse(said("description"), () => ""),
      // Objects have their numbers in order.
      rows: pipe(
        Array.groupBy([{ name: "", index: "0", value: "" }, ...properties], ({ index }) => index),
        Record.values,
        Array.map((some) => Record.fromEntries(Array.map(some, ({ name, value }) => [name, value] as const))),
      ),
    }),
  );
};

/** What an answer says of one thing. */
export const one =
  <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  ({ rows }: Told): Effect.Effect<S["Type"], Failure.ModuleError> =>
    Effect.catch(Schema.decodeEffect(schema)(rows[0]), () => Failure.undocumented);

/** What an answer says of several things. Each has the property that tells it from the others. */
export const several =
  <S extends Schema.ConstraintDecoder<unknown>>(own: string, schema: S) =>
  ({ rows }: Told): Effect.Effect<ReadonlyArray<S["Type"]>, Failure.ModuleError> =>
    Effect.catch(
      Schema.decodeEffect(Schema.Array(schema))(Array.filter(rows, (row) => row[own] !== undefined)),
      () => Failure.undocumented,
    );

/** All values of a property. */
export const all =
  (name: string) =>
  ({ rows }: Told): ReadonlyArray<string> =>
    Array.getSomes(Array.map(rows, (row) => Record.get(row, name)));
