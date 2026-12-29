/** The program that looks for malware in files, as far as the rest of wsctl knows it. */
import { Context, type Effect, type Stream } from "effect";

import type { Scan } from "#domain/StoredFile";

import type { ModuleError } from "./ModuleError.ts";

/** What a scanner says once it has looked. */
export type Verdict = Exclude<Scan, { readonly _tag: "Waiting" }>;

/** A program that looks for malware, whichever way it is spoken to. */
export interface Scanning {
  /** Looks at a file. What goes wrong while the file is read is told as it is. */
  readonly scan: <E, R>(content: Stream.Stream<Uint8Array, E, R>) => Effect.Effect<Verdict, E | ModuleError, R>;
  /** What the program says of itself, which shows that it is there. */
  readonly about: Effect.Effect<string, ModuleError>;
}

/** The program, or nothing where whoever runs wsctl has named none. */
export class Scanner extends Context.Service<Scanner, Scanning | null>()("wsctl/server/modules/Scanner") {}
