/** What the lists of staff say while there is nothing in them. */
import { Struct } from "effect";

import type { Nothing } from "#components/Show";
import type { Wording } from "#components/Words";

/** What there would be, and the way to the first one. Whoever looks for some of them only hears that none fits. */
export const nothingIn = (
  { messages: { common } }: Wording,
  narrowing: object,
  whole: Required<Nothing>,
): Required<Nothing> => (Struct.keys(narrowing).length > 0 ? { text: common.notFound, add: null } : whole);
