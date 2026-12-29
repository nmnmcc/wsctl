/** The command `reseal`: after there is a new key, it seals with that what the keys before have sealed. */
import { Array, Console, Effect } from "effect";
import { Command } from "effect/cli";

import { Resealing } from "#domain/Health";
import { texts } from "#localization/catalogs/en/staff/index";
import { secretsText } from "#localization/Findings";
import * as SealedSecrets from "#server/SealedSecrets";
import { Vault } from "#server/security/Vault";

import { answer, format, json } from "./Answering.ts";
import { codes, Ended } from "./Ending.ts";

const { health: own } = texts.health;

const report = Effect.fnUntraced(function* ({ lost, old, sealed }: Resealing) {
  const words = yield* format;
  const { names } = yield* Vault;
  const isLeft = Array.isReadonlyArrayNonEmpty(old);
  return [
    Array.isReadonlyArrayEmpty(sealed)
      ? "Nothing was sealed anew."
      : `Sealed anew with the first key in WSCTL_SECRET_KEY: ${secretsText(texts, words, sealed)}.`,
    ...(isLeft
      ? [
          `✗ Still sealed with another key: ${secretsText(texts, words, old)}. Restart every wsctl that does not have the first key yet, and run this again.`,
        ]
      : ["✓ Everything that can be read is sealed with the first key."]),
    ...(!isLeft && names.length > 1
      ? [
          "  The others are only needed for what wsctl has given away: links to unsubscribe, and calendars that staff follow.",
        ]
      : []),
    ...(Array.isReadonlyArrayEmpty(lost) ? [] : [`✗ ${own.SecretsLost.text(secretsText(texts, words, lost))}`]),
  ];
});

export const reseal = Command.make("reseal", { json }, (asked) =>
  Effect.gen(function* () {
    const done = yield* SealedSecrets.reseal;
    if (asked.json) yield* answer(Resealing, done);
    else yield* Console.log(Array.join(yield* report(done), "\n"));
    return Array.isReadonlyArrayEmpty([...done.old, ...done.lost])
      ? undefined
      : yield* new Ended({ code: codes.attention });
  }),
).pipe(
  Command.withDescription("Seal all stored secrets with the first key in WSCTL_SECRET_KEY, so that the others can go"),
);
