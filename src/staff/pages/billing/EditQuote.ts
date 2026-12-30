/** What changes a quote, and how a form holds one. */
import { Struct } from "effect";
import { UiHttpApi } from "effect/ui";

import type { QuoteInput, StaffQuoteView } from "#domain/Quotes";

import { commands } from "../../Client.ts";

export class EditQuote extends UiHttpApi.CommandService<EditQuote>()("staff/EditQuote", {
  ...commands,
  group: "staffQuotes",
  endpoint: "edit",
}) {}
export class SendQuote extends UiHttpApi.CommandService<SendQuote>()("staff/SendQuote", {
  ...commands,
  group: "staffQuotes",
  endpoint: "send",
}) {}

export const inputOf = ({ currency, deposit, recipient, ...quote }: StaffQuoteView): QuoteInput => ({
  ...Struct.pick(quote, ["introduction", "lines", "notes", "reminder", "staffNotes", "steps", "subject", "validUntil"]),
  recipient:
    recipient._tag === "Customer"
      ? { _tag: "Customer", id: recipient.id }
      : { _tag: "Prospect", prospect: recipient.prospect, currency: currency.code },
  deposit: deposit === null ? null : Struct.pick(deposit, ["restAfter", "share"]),
});
