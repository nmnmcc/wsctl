/** Programs elsewhere that send mails to a list of people, which has on it whoever wants news here. */
import type { DateTime, Effect } from "effect";

import type { Subscriber } from "#domain/MailingLists";

import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

export type { Subscriber } from "#domain/MailingLists";

/** Somebody whom the program has been told of. */
export interface Known {
  /** By what the program knows them, as it has answered. */
  readonly reference: string;
  /** What it was told the last time. The address can have been another one. */
  readonly told: Subscriber;
}

/** A list, opened with the settings of the operator. */
export interface MailingList {
  /**
   * Which list it is, by what is the same for no other one, be it that of another account. It is asked each time before
   * anything else, and shows as well whether the program lets wsctl in. If it changes, everybody is told of anew, and those on
   * the former list are left alone. Nothing changes there.
   */
  readonly list: Effect.Effect<string, ModuleError>;
  /** Sees to it that the program has a place for everything that it is told of somebody. */
  readonly prepare: Effect.Effect<void, ModuleError>;
  /**
   * Has somebody be on the list, as they are now. If the program knows the address and the person has left there, that
   * stays so, and the answer says since when. Whoever is known already is only described anew. If they are gone there, they
   * are made again.
   */
  readonly put: (
    subscriber: Subscriber,
    known: Known | null,
  ) => Effect.Effect<{ readonly reference: string; readonly leftAt: DateTime.Utc | null }, ModuleError>;
  /** Puts somebody back on the list who has left, and has agreed again since. */
  readonly rejoin: (reference: string) => Effect.Effect<void, ModuleError>;
  /** Takes somebody off the list who wants no more news. Whoever is gone there needs nothing done. */
  readonly leave: (reference: string) => Effect.Effect<void, ModuleError>;
  /** Deletes somebody there who is no customer any more. Whoever is gone there needs nothing done. */
  readonly forget: (reference: string) => Effect.Effect<void, ModuleError>;
  /**
   * Whoever has left there since a moment and is still off the list. It may name more than these, such as those who were
   * taken off by wsctl.
   */
  readonly left: (since: DateTime.Utc) => Effect.Effect<ReadonlyArray<string>, ModuleError>;
}

/** A program of a plugin. */
export type MailingListModule = AccountModule<null, MailingList>;
