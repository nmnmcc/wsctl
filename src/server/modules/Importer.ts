/**
 * Readers of other systems. What one has read becomes the files and the plan of an import, which people can read,
 * correct and take over like any others.
 */
import { type Effect, Schema } from "effect";

import type { ImportFile, ImportPlan, RowOf } from "#domain/Imports";

import type { Module } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

/** A line of a file, by the names of its columns. What is empty can be left out. */
export type Line<File extends ImportFile = ImportFile> = { readonly [Column in keyof RowOf<File>]?: string };

/** The lines of each file that comes of it. */
export type Lines = { readonly [File in ImportFile]?: ReadonlyArray<Line<File>> };

/**
 * What somebody has to know of besides the files, as it is not brought or comes in another way:
 * - `drafts`: invoices that were never issued
 * - `accepted`: quotes that somebody has accepted, as the invoices for them come
 * - `returns`: invoices that only reverse another one, which comes as refunded
 * - `attachments`: files of tickets, as they are not there any more or nobody gives them away
 * - `fields`: values of custom fields
 * - `kept`: cards and bank accounts that can be charged, and that no payment provider has
 * - `options`: configurable options of services
 * - `extras`: what domains have besides the name, such as the protection of their owner
 * - `unnamed`: groups of products and custom fields, of which nobody tells what they are called
 * - `guessed`: custom fields, of which nobody tells what is filled in there
 * - `addons`: products that were made of the add-ons that customers have, as nobody tells which ones there are
 * - `unpriced`: extensions that have extras, of which nobody tells what these cost
 * - `people`: people who sign in to an account beside its owner, of whom nobody told what they may do: contacts without access in the files
 * - `passwords`: accounts of which no password came
 * - `uninvoiced`: services for which the other system writes no invoices, as wsctl will
 * - `lapsed`: promotions that nobody can use any more
 * - `conditional`: promotions that ask for something to which wsctl has no rule
 * - `reduced`: services whose promotion ends with one of their renewals, which nobody will know here
 * - `translations`: news in another language than the original
 */
export type Told =
  | "drafts"
  | "accepted"
  | "returns"
  | "attachments"
  | "fields"
  | "kept"
  | "options"
  | "extras"
  | "unnamed"
  | "guessed"
  | "addons"
  | "unpriced"
  | "people"
  | "passwords"
  | "uninvoiced"
  | "lapsed"
  | "conditional"
  | "reduced"
  | "translations";

/** What the files name differently than wsctl does, with the name of the other system. */
export type Plan = typeof ImportPlan.Encoded;

/** What a file is called that comes along. The reader makes that up, as what it was called there never becomes a path. */
export const EnclosureName = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][\w-]{0,99}(?:\.[A-Za-z0-9]{1,10})?$/));

/** A file that the lines name, such as one that was sent with a ticket. */
export interface Enclosure {
  readonly name: string;
  /** Asks for it. That is done for one after the other, as there can be many and large ones. */
  readonly content: Effect.Effect<Uint8Array, ModuleError>;
}

/** What was read of another system. */
export interface Taken {
  readonly plan: Plan;
  readonly lines: Lines;
  readonly enclosures?: ReadonlyArray<Enclosure>;
  /** How many there are of what does not come, or comes in another way. */
  readonly told: Readonly<Partial<Record<Told, number>>>;
}

/** A reader of a plugin. It needs what `R` says, and nothing of wsctl, as somebody can read before anything is set up here. */
export interface ImporterModule<R> extends Module<null> {
  /** Reads everything, and changes nothing there. It is told where and as whom, as its settings say. */
  readonly read: (settings: Schema.Json) => Effect.Effect<Taken, ModuleError, R>;
}
