/** Cancels an invoice that is not paid. */
import { UiHttpApi } from "effect/ui";

import { commands } from "../../Client.ts";

export class CancelInvoice extends UiHttpApi.CommandService<CancelInvoice>()("staff/CancelInvoice", {
  ...commands,
  group: "staffBilling",
  endpoint: "cancelInvoice",
}) {}
