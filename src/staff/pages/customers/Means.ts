/** With what somebody signs in, in words. */
import { Array } from "effect";

import type { Wording } from "#components/Words";
import type { Means } from "#domain/Users";

/** The services by their names, as one of them says nothing by itself. */
export const waysIn = ({ messages: { vocabulary } }: Wording, { signInWith, ways }: Means): ReadonlyArray<string> => [
  ...Array.flatMap(ways, (way) => (way === "service" ? [] : [vocabulary.signInWay[way]])),
  ...signInWith,
];
