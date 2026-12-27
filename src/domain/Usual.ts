/** Fields that have a usual value, so that whoever means that need not say it. */
import { Effect, Schema } from "effect";

/**
 * Has a field be this value if it is left out: in the JSON of a program, and where a program in TypeScript makes the whole. So a
 * field that comes later with one breaks no program.
 */
export const usually =
  <S extends Schema.Constraint & Schema.WithoutConstructorDefault>(value: S["Encoded"] & S["~type.make.in"]) =>
  (schema: S): Schema.withDecodingDefaultKey<Schema.withConstructorDefault<S>> => {
    const usual = Effect.succeed(value);
    return Schema.withDecodingDefaultKey<Schema.withConstructorDefault<S>>(usual)(
      Schema.withConstructorDefault<S>(usual)(schema),
    );
  };
