/** What is said of the license of a service, to its customer as to staff. */
import { Array, String } from "effect";
import type { Html } from "effect/ui/html";

import type { LicensePlace, StaffLicense } from "#domain/Licenses";

import { Copyable } from "./Copyable.ts";
import { Breaking, Facts, Recent } from "./Show.ts";
import type { Wording } from "./Words.ts";

/** Where a program runs, as far as it tells that. */
export const PlaceText = <M>(h: Html.H<M>, { directory, domain, address }: LicensePlace) =>
  Breaking(h, Array.join(Array.filter([domain, address, directory], String.isNonEmpty), " · "));

/** The key is there for whoever may read it. */
export const LicenseFacts = <M>(h: Html.H<M>, words: Wording, license: Omit<StaffLicense, "uses">) => {
  const { license: own } = words.messages;
  const { binds, key, movesLeft, place, usedAt } = license;
  const isBound = Array.isReadonlyArrayNonEmpty(binds);
  return Facts(h, [
    [own.key, key === null ? null : Copyable(h, { key: "license", props: { text: key } })],
    [own.place, !isBound ? own.anywhere : place === null ? own.unused : PlaceText(h, place)],
    [own.since, !isBound || place === null ? null : Recent(h, words, place.since)],
    [own.checkedAt, usedAt === null ? null : Recent(h, words, usedAt)],
    [own.movesLeft, !isBound || movesLeft === null ? null : words.format.number(movesLeft)],
  ]);
};
