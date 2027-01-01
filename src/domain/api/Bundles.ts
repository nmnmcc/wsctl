/** Bundles for staff, who put them together. Customers find them in the store. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import {
  BundleFilter,
  BundleInput,
  Bundles,
  BundleStop,
  BundleTrial,
  BundleTrialResult,
  BundleUse,
  BundleView,
} from "../Bundles.ts";
import { Cycle } from "../Cycle.ts";
import { NotFound, Refused } from "../Errors.ts";
import { BundleId, ProductId } from "../Ids.ts";
import { BundleChoosable } from "../Selling.ts";
import { AreaOfStaff, NeedsOfStaff, StaffAccess, StaffIdentity } from "./Access.ts";

const error = [Refused, NotFound];
const params = { id: BundleId };

/** The bundles of products and domains that are sold together at a price of their own. */
export class StaffBundlesApi extends HttpApiGroup.make("staffBundles")
  .add(
    /** The bundles, the newest first, with how often each was sold. */
    HttpApiEndpoint.get("list", "/bundles", { query: BundleFilter, success: Bundles, error }),
    /**
     * Puts a bundle together. Each part is a product or a domain, of which the bundle says as much as it wants, and leaves
     * the rest to the customer. It costs what is said for all parts together, or less by what each part says.
     */
    HttpApiEndpoint.post("add", "/bundles", { payload: BundleInput, success: BundleId, error }).annotate(
      NeedsOfStaff,
      "catalog.change",
    ),
    /** A bundle with its parts. */
    HttpApiEndpoint.get("get", "/bundles/:id", { params, success: BundleView, error }),
    /**
     * What can be chosen for a product of a bundle, with what that adds to its price in a cycle, or in the shortest one if
     * that is for the customer to choose.
     */
    HttpApiEndpoint.get("choosable", "/bundle-products/:id", {
      params: { id: ProductId },
      query: { cycle: Schema.optionalKey(Cycle) },
      success: BundleChoosable,
      error,
    }).annotate(NeedsOfStaff, "catalog.change"),
    /**
     * Works out what a bundle would cost while it is still put together: each of its parts by itself and in the bundle, in
     * every currency in which all of them are sold.
     */
    HttpApiEndpoint.post("try", "/bundle-trials", { payload: BundleTrial, success: BundleTrialResult, error }).annotate(
      NeedsOfStaff,
      "catalog",
    ),
    /** What came of a bundle: when it was ordered, and what those orders brought in, with all that is in them. */
    HttpApiEndpoint.get("use", "/bundles/:id/use", { params, success: BundleUse, error }).annotate(
      NeedsOfStaff,
      "reports.promotions",
    ),
    /** Changes a bundle. What was ordered with it before is renewed as was agreed. */
    HttpApiEndpoint.put("edit", "/bundles/:id", { params, payload: BundleInput, error }).annotate(
      NeedsOfStaff,
      "catalog.change",
    ),
    /** Ends a bundle before its last day, or lets it go on. */
    HttpApiEndpoint.put("stop", "/bundles/:id/stopped", { params, payload: BundleStop, error }).annotate(
      NeedsOfStaff,
      "catalog.change",
    ),
    /** Deletes a bundle that nobody has ordered. */
    HttpApiEndpoint.delete("remove", "/bundles/:id", { params, error }).annotate(NeedsOfStaff, "catalog.delete"),
  )
  .annotate(AreaOfStaff, "catalog")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
