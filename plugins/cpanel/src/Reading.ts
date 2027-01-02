import { Schema } from "effect";

/** What a function of cPanel's own API tells through WHM. */
export const telling = <S extends Schema.Constraint>(data: S) =>
  Schema.Struct({ data: Schema.Struct({ uapi: Schema.Struct({ data }) }) });
