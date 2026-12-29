/** Every table, for what has to be done wherever something of a kind is kept. */
import { is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { Array, pipe, Record } from "effect";

import * as schema from "./schema/index.ts";

export const every = pipe(
  Record.values(schema),
  Array.filter((each): each is typeof each & PgTable => is(each, PgTable)),
);
