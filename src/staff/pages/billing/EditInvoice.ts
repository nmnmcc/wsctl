/** The call that writes an invoice anew which has no number yet, on its page and in the form of a proforma. */
import { UiHttpApi } from "effect/ui";

import { commands } from "../../Client.ts";

export class EditInvoice extends UiHttpApi.CommandService<EditInvoice>()("staff/EditInvoice", {
  ...commands,
  group: "staffBilling",
  endpoint: "editInvoice",
}) {}
