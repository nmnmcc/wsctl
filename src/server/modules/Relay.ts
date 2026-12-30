/** Services that take letters and deliver them, and are spoken to in another way than mail servers are. */
import type { Effect } from "effect";

import type { Email } from "#domain/Text";

import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

interface Correspondent {
  /** Empty if nobody has said it. */
  readonly name: string;
  readonly address: Email;
}

/** A letter for one reader. Whoever gets a copy is the reader of a letter of their own. */
export interface Letter {
  readonly from: Correspondent;
  readonly to: Correspondent;
  readonly replyTo: Email | null;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  /**
   * What stands in its head besides, by name. `Message-ID` stays the same when the letter is sent again, and with
   * `References` programs show together what belongs together.
   */
  readonly headers: Readonly<Record<string, string>>;
  /** Whether readers can unsubscribe from letters of its kind, as from news and offers. Many services want these apart. */
  readonly isBulk: boolean;
  readonly enclosures: ReadonlyArray<{ readonly name: string; readonly type: string; readonly content: Uint8Array }>;
  /** All of it as mail servers pass it on, for services that take it so. */
  readonly whole: Effect.Effect<Uint8Array, ModuleError>;
}

/** A service that delivers letters, opened with the settings of the operator. */
export interface Relay {
  /** The address from which letters come that name no other. */
  readonly from: Email;
  /** Finds out whether the service lets wsctl in, and sends nothing. */
  readonly trial?: Effect.Effect<void, ModuleError>;
  /**
   * Hands over a letter. It is refused only if the service would never take this one, as wsctl does not try it again then.
   * Whatever else goes wrong, such as a key that has ended, leaves it waiting.
   */
  readonly send: (letter: Letter) => Effect.Effect<void, ModuleError>;
}

export type RelayModule = AccountModule<null, Relay>;
