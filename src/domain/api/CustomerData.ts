/** What is kept about a customer, as one file, and what customers want to have done with it. */
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { DataQuery } from "../CustomerData.ts";
import {
  DataRequestEntry,
  DataRequestFilter,
  DataRequestView,
  ErasureRefusal,
  Postponement,
  Telling,
} from "../DataRequests.ts";
import { NotFound, Refused } from "../Errors.ts";
import { CustomerId, DataRequestId } from "../Ids.ts";
import { Page } from "../Page.ts";
import { AreaOfStaff, Confirmed, NeedsOfStaff, StaffAccess, StaffIdentity, TakesAway } from "./Access.ts";

export class CustomerDataApi extends HttpApiGroup.make("customerData")
  .add(
    /** The parts that are asked for. Every download is in the activity log of the customer. */
    HttpApiEndpoint.get("file", "/customers/:id/data", {
      params: { id: CustomerId },
      query: DataQuery,
      success: HttpApiSchema.StreamUint8Array({ contentType: "application/json" }),
      error: [Refused, NotFound],
    })
      .annotate(TakesAway, "itself")
      .middleware(Confirmed),
  )
  // Whoever answers for the data of customers, as they also close their accounts.
  .annotate(AreaOfStaff, "customers.close")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}

const params = { id: DataRequestId };
const error = [Refused, NotFound];

/**
 * What customers ask to know of what is kept about them, or to have erased. An erasure is agreed to by giving the account
 * a day for it, with `customers.close` or `customers.eraseOn`; the request follows from that.
 */
export class DataRequestsApi extends HttpApiGroup.make("dataRequests")
  .add(
    /** The requests of all customers, the latest first. */
    HttpApiEndpoint.get("list", "/data-requests", {
      query: DataRequestFilter,
      success: Page(DataRequestEntry),
      error,
    }),
    /** One of them, with what speaks against erasing the account now, and how much staff noted for themselves. */
    HttpApiEndpoint.get("get", "/data-requests/:id", { params, success: DataRequestView, error }),
    /**
     * Answers somebody who wants to know what is kept about them. With `withNotes` they can load for 30 days what staff
     * noted about them as well.
     */
    HttpApiEndpoint.post("tell", "/data-requests/:id/tell", { params, payload: Telling, error })
      .annotate(NeedsOfStaff, "customers.close")
      .middleware(Confirmed),
    /** Says to a customer why nothing is erased now. They get a mail with the reasons. */
    HttpApiEndpoint.post("decline", "/data-requests/:id/decline", { params, payload: ErasureRefusal, error }).annotate(
      NeedsOfStaff,
      "customers.close",
    ),
    /** Takes longer for the answer, at most three times as long as usual, and tells the customer why. */
    HttpApiEndpoint.post("postpone", "/data-requests/:id/postpone", { params, payload: Postponement, error }).annotate(
      NeedsOfStaff,
      "customers.close",
    ),
  )
  .annotate(AreaOfStaff, "customers.close")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
