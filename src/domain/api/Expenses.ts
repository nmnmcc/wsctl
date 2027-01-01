/** What the operator itself pays. */
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { NotFound, Refused } from "../Errors.ts";
import { ExpenseEntry, ExpenseFilter, ExpenseInput, ExpenseOrder, ExpenseView } from "../Expenses.ts";
import { ExpenseFileId, ExpenseId } from "../Ids.ts";
import { AreaOfStaff, NeedsOfStaff, StaffAccess, StaffIdentity } from "./Access.ts";
import { Download, FilesFor, OnlyFiles, UploadLimit, withFiles } from "./Files.ts";

const error = [Refused, NotFound];
const params = { id: ExpenseId };
const file = { id: ExpenseFileId };

/** What the operator pays and what belongs to no customer, such as servers, licences and fees. */
export class ExpensesApi extends HttpApiGroup.make("expenses")
  .add(
    /** What was paid, the latest first unless another order is asked for. */
    HttpApiEndpoint.get("list", "/expenses", {
      query: ExpenseFilter,
      success: ExpenseOrder.Part(ExpenseEntry),
      error,
    }),
    /** Enters something that was paid, with its files. */
    HttpApiEndpoint.post("add", "/expenses", { payload: withFiles(ExpenseInput), success: ExpenseId, error })
      .annotate(NeedsOfStaff, "billing.change")
      .annotate(FilesFor, "downloads")
      .middleware(UploadLimit),
    /** One expense, with its files. */
    HttpApiEndpoint.get("expense", "/expenses/:id", { params, success: ExpenseView, error }),
    /** Changes an expense, as long as no accountant has it. */
    HttpApiEndpoint.put("edit", "/expenses/:id", { params, payload: ExpenseInput, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** Deletes an expense with its files, as long as no accountant has it. */
    HttpApiEndpoint.delete("remove", "/expenses/:id", { params, error }).annotate(NeedsOfStaff, "billing.delete"),
    /** Adds files to an expense, also to one that an accountant has. */
    HttpApiEndpoint.post("addFiles", "/expenses/:id/files", { params, payload: OnlyFiles, error })
      .annotate(NeedsOfStaff, "billing.change")
      .annotate(FilesFor, "downloads")
      .middleware(UploadLimit),
    /** A file of an expense. */
    HttpApiEndpoint.get("file", "/expenses/files/:id", { params: file, success: Download, error }),
    /** Deletes a file of an expense, as long as no accountant has that. */
    HttpApiEndpoint.delete("removeFile", "/expenses/files/:id", { params: file, error }).annotate(
      NeedsOfStaff,
      "billing.delete",
    ),
  )
  .annotate(AreaOfStaff, "billing")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
