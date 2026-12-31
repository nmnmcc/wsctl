/** What suppliers have sent to the operator as e-invoices. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { NotFound, Refused } from "../Errors.ts";
import { SupplierFileId, SupplierInvoiceId } from "../Ids.ts";
import { Page } from "../Page.ts";
import { Forwarding, InboxView, SupplierInvoiceFilter, SupplierInvoiceView } from "../SupplierInvoices.ts";
import { AreaOfStaff, NeedsOfStaff, StaffAccess, StaffIdentity } from "./Access.ts";
import { Download } from "./Files.ts";

const error = [Refused, NotFound];

/** E-invoices that suppliers have sent to the operator, through an access point or a national system for invoices. */
export class SupplierInvoicesApi extends HttpApiGroup.make("supplierInvoices")
  .add(
    /** What suppliers have sent, the latest first. */
    HttpApiEndpoint.get("list", "/supplier-invoices", {
      query: SupplierInvoiceFilter,
      success: Page(SupplierInvoiceView),
      error,
    }),
    /** Where wsctl looks for them, and when it has done so last. */
    HttpApiEndpoint.get("inboxes", "/supplier-invoices/inboxes", { success: Schema.Array(InboxView), error }),
    /** A file of one of them, as the supplier has sent it. */
    HttpApiEndpoint.get("file", "/supplier-invoices/files/:id", {
      params: { id: SupplierFileId },
      success: Download,
      error,
    }),
    /** Sends one of them to an address, with its files, once all of these are checked. */
    HttpApiEndpoint.post("forward", "/supplier-invoices/:id/forward", {
      params: { id: SupplierInvoiceId },
      payload: Forwarding,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
  )
  .annotate(AreaOfStaff, "billing")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
