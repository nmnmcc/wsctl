/**
 * What a list can be asked about its entries: for those of whom something is true, or for all others. In an address
 * `closed` stands for those that are closed, and `-closed` for all but those.
 */
import { Predicate, Schema, type SchemaAST, SchemaTransformation } from "effect";

import { isMarked } from "./Marks.ts";

/** All of whom this is not true. */
export interface AllBut<A> {
  readonly allBut: A;
}

/** Within how many days something is, or for how many. `-0` is no number of them, as it leaves out those of `0`. */
export const SomeDays = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: 3650 }),
  Schema.makeFilter((days: number) => !globalThis.Object.is(days, -0), {
    expected: "a number without a sign",
    problem: { _tag: "Unknown" },
  }),
);

const mark = "wsctl/all-but";

/** What can be asked for, or left out. */
export const orAllBut = <A, E extends number | string>(value: Schema.Codec<A, E>) =>
  Schema.Union([
    // It comes first, as a word that people chose themselves can begin with anything.
    Schema.TemplateLiteralParser(["-", value]).pipe(
      Schema.decodeTo(
        Schema.Struct({ allBut: Schema.toType(value) }),
        SchemaTransformation.transform({
          decode: ([, allBut]) => ({ allBut }),
          encode: ({ allBut }) => ["-", allBut] as const,
        }),
      ),
    ),
    value,
  ]).annotate({ [mark]: true });

/** Whether a schema is one of those, for whoever has to say what it takes. */
export const canLeaveOut = (ast: SchemaAST.AST): boolean => isMarked(ast, mark);

export const isAllBut = <A>(asked: A | AllBut<A>): asked is AllBut<A> => Predicate.hasProperty(asked, "allBut");

/** What somebody has named, whether they ask for it or leave it out. */
export const named = <A>(asked: A | AllBut<A>): A => (isAllBut(asked) ? asked.allBut : asked);

/** The same as an address has it. */
export const written = <A extends number | string>(asked: A | AllBut<A>): string =>
  isAllBut(asked) ? `-${asked.allBut}` : `${asked}`;

/** Whether something is among what a filter asks for. */
export const isAsked = <A>(asked: A | AllBut<A> | undefined, isTrue: (value: A) => boolean): boolean =>
  asked === undefined || (isAllBut(asked) ? !isTrue(asked.allBut) : isTrue(asked));
