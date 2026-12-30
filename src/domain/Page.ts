/**
 * Lists in parts. A part says after which of its entries the next one begins,
 * so that nothing is told twice or left out when the list grows meanwhile.
 * Most lists begin with the newest entry. One that people put in order
 * themselves says by what, and then the place where a part begins names that
 * order too.
 */
import { Array, Option, Schema, SchemaTransformation, Struct } from "effect";

/** How many entries a part has, unless whoever asks says so, and how many at most. */
export const size = 50;
const largest = 200;

/** What a list in parts can be asked for: after which place a part begins, and how many entries it has at most. */
export const inParts = <P extends Schema.Constraint>(place: P) => ({
  before: Schema.optionalKey(place),
  limit: Schema.optionalKey(
    Schema.FiniteFromString.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: largest })),
  ),
});

/** A part of a list, with the place after which the next one begins, if there is more. */
export const partOf = <S extends Schema.Constraint, P extends Schema.Constraint>(entry: S, place: P) =>
  Schema.Struct({ entries: Schema.Array(entry), next: Schema.NullOr(place) });

/** A part of a list whose entries are known by their IDs. */
export const Page = <S extends Schema.Constraint & { readonly fields: { readonly id: Schema.Constraint } }>(entry: S) =>
  partOf<S, S["fields"]["id"]>(entry, entry.fields.id);

export interface Page<A, Place = A extends { readonly id: infer Id } ? Id : never> {
  readonly entries: ReadonlyArray<A>;
  readonly next: Place | null;
}

/** How many entries whoever asks would like to have. */
export interface Asked {
  readonly limit?: number | undefined;
}

/** What a list in parts is asked for, as `inParts` reads it. */
export interface InParts<Place> extends Asked {
  readonly before?: Place | undefined;
}

/** So many are looked for: one more than fits, which tells whether there is more. */
export const oneMore = ({ limit = size }: Asked): number => limit + 1;

/** Makes a part of what was found when one entry more was looked for than fits. */
export const pageOf = <A extends { readonly id: unknown }>(
  found: ReadonlyArray<A>,
  { limit = size }: Asked,
): Page<A, A["id"]> => {
  const entries = Array.take(found, limit);
  return {
    entries,
    next: found.length > limit ? Option.getOrNull(Option.map(Array.last(entries), Struct.get("id"))) : null,
  };
};

/** What an entry can be put in order by: a text, a number, or its age, which its ID tells. */
export type Trait = keyof typeof written;

/** How that is written of the entry after which a part begins. The database reads it, so it says nothing else. */
const written = {
  text: /^[^\0]{0,200}$/,
  number: /^-?\d{1,60}(\.\d{1,6})?$/,
  age: /^$/,
};

const isWritten = (trait: Trait, value: string) => written[trait].test(value);

/** The ID of an entry, of whatever kind the list is. */
const EntryId = Schema.String.check(Schema.isUUID(7));

/** So many characters of a text decide about its place. */
export const deciding = 100;

/** The order that a list is in, and what its address says once someone presses the head of a column. */
export interface Sorting<By> {
  readonly now: { readonly by: By; readonly isDescending: boolean };
  readonly pressed: (by: By) => string;
}

/** An order as an address has it. */
export const inAddress = <By extends string>({ by, isDescending }: Sorting<By>["now"]): string =>
  `${isDescending ? "-" : ""}${by}`;

/**
 * By what the entries of a list can be put in order. In an address `owed` begins
 * with those who owe least, and `-owed` with those who owe most.
 */
export const ordering = <const Traits extends { readonly [Name in keyof Traits]: Trait }>({
  traits,
  usual,
}: {
  readonly traits: Traits;
  /** The order that nobody has asked for. */
  readonly usual: { readonly by: keyof Traits & string; readonly isDescending: boolean };
}) => {
  const names = Struct.keys(traits);
  const By = Schema.Literals(names);
  // Whoever asks for an order that there is not is told all that there are.
  const Order = Schema.Literals(Array.flatMap(names, (by) => [by, `-${by}` as const])).pipe(
    Schema.decodeTo(
      Schema.TemplateLiteralParser([Schema.Literals(["", "-"]), By]),
      SchemaTransformation.passthrough({ strict: false }),
    ),
    Schema.decodeTo(
      Schema.Struct({ by: By, isDescending: Schema.Boolean }),
      SchemaTransformation.transform({
        decode: ([sign, by]) => ({ by, isDescending: sign === "-" }),
        encode: ({ by, isDescending }) => [isDescending ? "-" : "", by] as const,
      }),
    ),
  );
  const Place = Schema.String.check(
    Schema.isPattern(/^[^~]+~[^]*~[\da-f-]{36}$/, { expected: "what next says in the part of the list before" }),
  ).pipe(
    Schema.decodeTo(
      Schema.TemplateLiteralParser([Order, "~", Schema.String, "~", EntryId]),
      SchemaTransformation.passthrough({ strict: false }),
    ),
    Schema.decodeTo(
      Schema.Struct({ order: Schema.toType(Order), value: Schema.String, id: EntryId }).check(
        Schema.makeFilter(({ order, value }) => isWritten(traits[order.by], value), {
          expected: "a place in the list",
        }),
      ),
      SchemaTransformation.transform({
        decode: ([order, , value, , id]) => ({ order, value, id }),
        encode: ({ id, order, value }) => [order, "~", value, "~", id] as const,
      }),
    ),
  );
  type Wanted = { readonly order?: typeof Order.Type; readonly before?: typeof Place.Type };
  /** A part goes on in the order in which the list began, whatever is asked for besides. */
  const of = ({ before, order }: Wanted): typeof Order.Type => before?.order ?? order ?? usual;
  return {
    traits,
    of,
    /** What the filter of the list has for it. */
    fields: { order: Schema.optionalKey(Order), ...inParts(Place) },
    /** For the heads of the columns. A text begins with A at first, and anything else with the greatest. */
    sorting: (asked: Wanted): Sorting<keyof Traits & string> => {
      const now = of(asked);
      return {
        now,
        pressed: (by) => inAddress({ by, isDescending: by === now.by ? !now.isDescending : traits[by] !== "text" }),
      };
    },
    /** A part of the list, with the place after which the next one begins, if there is more. */
    Part: <S extends Schema.Constraint>(entry: S) => partOf(entry, Place),
  };
};
