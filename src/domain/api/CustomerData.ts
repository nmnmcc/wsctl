/** What is kept about a customer, as files, and what customers want to have done with it. */
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { DataQuery } from "../CustomerData.ts";
import {
  DataSending,
  DataSurvey,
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

const ofCustomer = { params: { id: CustomerId }, error: [Refused, NotFound] };

export class CustomerDataApi extends HttpApiGroup.make("customerData")
  .add(
    /** How much is kept of each part, and what a copy that is given out has to go by. */
    HttpApiEndpoint.get("survey", "/customers/:id/data/survey", { ...ofCustomer, success: DataSurvey }),
    /**
     * The parts that are asked for, as JSON with all that is known of each record but passwords and secrets. What staff
     * noted and what a service said of a fraud are only in it if they are named. Every download is in the activity log of
     * the customer.
     */
    HttpApiEndpoint.get("file", "/customers/:id/data", {
      ...ofCustomer,
      query: DataQuery,
      success: HttpApiSchema.StreamUint8Array({ contentType: "application/json" }),
    })
      .annotate(TakesAway, "itself")
      .middleware(Confirmed),
    /** Some parts as a PDF for people to read, in the language of the customer. It has the main facts of each record. */
    HttpApiEndpoint.get("document", "/customers/:id/data/document", {
      ...ofCustomer,
      query: DataQuery,
      success: HttpApiSchema.StreamUint8Array({ contentType: "application/pdf" }),
    })
      .annotate(TakesAway, "itself")
      .middleware(Confirmed),
    /**
     * Gives the customer a copy that they can load for some days, and tells them so by mail. It is for those who have
     * asked for it elsewhere, such as on the phone: it is kept as a request of theirs of that day, with this as its
     * answer. A request that waits already is answered with `tell`.
     */
    HttpApiEndpoint.post("send", "/customers/:id/data", { ...ofCustomer, payload: DataSending, success: DataRequestId })
      .annotate(NeedsOfStaff, "customers.close")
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
    /** One of them, with what speaks against erasing the account now, and how much is kept. */
    HttpApiEndpoint.get("get", "/data-requests/:id", { params, success: DataRequestView, error }),
    /**
     * Answers somebody who wants to know what is kept about them. The parts that are named can be loaded for some days,
     * also what staff noted for themselves.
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
