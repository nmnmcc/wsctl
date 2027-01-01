/** The token of a payment method: sealed for charging, and digested for finding it again. */
import { Array, Effect, Redacted, String } from "effect";

import type { KeptNames } from "../modules/Gateway.ts";
import type { Sealed } from "./Sealed.ts";
import * as Tokens from "./Tokens.ts";
import { Vault } from "./Vault.ts";

export const digestOf = Tokens.digestOf;

/** What goes into the database, and nothing that can be charged with directly. */
export const stored = (token: Redacted.Redacted) =>
  Effect.all({
    token: Vault.use((vault) => vault.seal("payment", token)),
    digest: digestOf(token),
  });

/** Opens a token only at the boundary that speaks to its processor. */
export const open = (sealed: Sealed<"payment">) => Vault.use((vault) => vault.open("payment", sealed));

/** What a processor calls something that it has kept for another system, until that is known here. No name has a space. */
export const sealNames = (names: KeptNames) =>
  Vault.use((vault) => vault.seal("payment", Redacted.make(Array.join(Redacted.value(names), " "))));

export const openNames = (sealed: Sealed<"payment">) =>
  Effect.map(open(sealed), (names): KeptNames => Redacted.make(String.split(Redacted.value(names), " ")));
