/** Why a payment is disputed, in the language of whoever reads, or in the words of the provider where they say something else. */
import type { DisputeEntry } from "#domain/Disputes";

import type { Messages } from "./Messages.ts";

export const disputeReason = (
  { vocabulary }: Pick<Messages, "vocabulary">,
  { cause, reason }: Pick<DisputeEntry, "cause" | "reason">,
): string => (cause === null ? reason : vocabulary.disputeCause[cause]);
