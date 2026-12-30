/** Places where files can lie: the machine itself, and the services of others, whose drivers plugins bring. */
import type { DateTime, Effect, Stream } from "effect";

import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

/** A file as a place lists it. */
export interface Listed {
  readonly name: string;
  /** In bytes. */
  readonly size: number;
  readonly modified: DateTime.Utc;
}

/** A place knows files by their names alone. Which file lies in which place is for `Stores` to know. */
export interface Place {
  /** What the log calls it. */
  readonly title: string;
  /** Finds out whether it takes files, without leaving anything there. */
  readonly look: Effect.Effect<void, ModuleError>;
  /**
   * Writes what a stream brings under a name, in the place of what was there, and answers how many bytes that were. A
   * place where files are seen before they are whole calls this one by the name of the draft until then. If a connection
   * breaks off, that stays there, so whoever writes under ever new names uses one draft for all of them, and writes one
   * after the other.
   */
  readonly write: <E, R>(
    name: string,
    content: Stream.Stream<Uint8Array, E, R>,
    draft?: string,
  ) => Effect.Effect<number, E | ModuleError, R>;
  /** What a file holds. One that is not there is refused. */
  readonly read: (name: string) => Stream.Stream<Uint8Array, ModuleError>;
  /** Removes a file if there is one. */
  readonly remove: (name: string) => Effect.Effect<void, ModuleError>;
  /** Every file there is, in no order. */
  readonly list: Stream.Stream<Listed, ModuleError>;
  /** What the right to do each of these is called there, if it has a name. */
  readonly rights?: Readonly<Record<"list" | "read" | "remove" | "write", string>>;
}

/** A service that keeps files, opened with the settings of the operator. */
export interface FileStore extends Place {
  /** A place of its own there for other files, which the list of the store itself does not have. */
  readonly folder: (name: string) => Place;
}

export interface Nature {
  /**
   * The settings that say where there the files lie, such as the name of a bucket. As nothing moves what is there
   * already, they stay as they were entered.
   */
  readonly where: ReadonlyArray<string>;
}

export type FileStoreModule = AccountModule<Nature, FileStore>;
