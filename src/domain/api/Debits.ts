/** The debits that the operator collects through their own bank: what is taken, the files for the bank, and what came back. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import {
  DebitEntry,
  DebitFileEntry,
  DebitFileFilter,
  DebitFilter,
  DebitReturned,
  DebitsWaiting,
  NewDebitFile,
} from "../Debits.ts";
import { NotFound, Refused } from "../Errors.ts";
import { DebitFileId, DebitId } from "../Ids.ts";
import { Page } from "../Page.ts";
import { AreaOfStaff, NeedsOfStaff, StaffAccess, StaffIdentity } from "./Access.ts";

const error = [Refused, NotFound];

const debit = { id: DebitId };
const file = { id: DebitFileId };

export class DebitsApi extends HttpApiGroup.make("debits")
  .add(
    /** The debits of all customers, the latest first. */
    HttpApiEndpoint.get("list", "/debits", { query: DebitFilter, success: Page(DebitEntry), error }),
    /** What waits for a file, in each way to pay with debits. wsctl makes the file by itself two bank days before. */
    HttpApiEndpoint.get("waiting", "/debits/waiting", { success: Schema.Array(DebitsWaiting), error }),
    /** Leaves out a debit that waits for a file. What it was for stays unpaid. */
    HttpApiEndpoint.post("leaveOut", "/debits/:id/omission", { params: debit, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /**
     * Notes that a debit came back. What it paid is owed again, and the customer gets a mail. If there is no account or no
     * mandate, nothing is taken with it any more.
     */
    HttpApiEndpoint.post("giveBack", "/debits/:id/return", { params: debit, payload: DebitReturned, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** The files for the bank, the latest first. */
    HttpApiEndpoint.get("files", "/debit-files", { query: DebitFileFilter, success: Page(DebitFileEntry), error }),
    /**
     * Makes a file of all debits that are due by a day, on which the bank takes the money. What was paid in another way in
     * the meantime is left out.
     */
    HttpApiEndpoint.post("make", "/debit-files", { payload: NewDebitFile, success: DebitFileId, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** A file for the bank: what is in it, and how it stands. */
    HttpApiEndpoint.get("file", "/debit-files/:id", { params: file, success: DebitFileEntry, error }),
    /**
     * The file itself, as banks take it (ISO 20022, pain.008.001.08). It holds the whole numbers of the accounts, of which
     * only the end is told elsewhere.
     */
    HttpApiEndpoint.get("content", "/debit-files/:id/content", {
      params: file,
      success: HttpApiSchema.StreamUint8Array({ contentType: "application/xml" }),
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Notes that the bank has a file. On its day the invoices in it are paid. */
    HttpApiEndpoint.put("handIn", "/debit-files/:id/handed-in", { params: file, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** Discards a file that the bank never got. The debits in it wait for another one. */
    HttpApiEndpoint.delete("withdraw", "/debit-files/:id", { params: file, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
  )
  .annotate(AreaOfStaff, "billing")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
