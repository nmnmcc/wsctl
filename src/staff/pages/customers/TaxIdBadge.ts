/** What is known about the number of a customer, in a word. */
import type { Html } from "effect/ui/html";

import { type Mood, Status } from "#components/Show";
import type { Wording } from "#components/Words";
import type { TaxIdState } from "#domain/TaxId";

type Known = TaxIdState | "silent";

const moods: Readonly<Record<Known, Mood>> = { awaited: "warn", confirmed: "good", unknown: "bad", silent: "bad" };

export const TaxIdBadge = <M>(h: Html.H<M>, { messages }: Wording, state: Known) =>
  Status(h, moods[state], messages.document.taxIds.states[state]);
