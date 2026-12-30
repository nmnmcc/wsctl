/** Links that count who follows them: for staff who make them, and for the visitors who follow them. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { NotFound, Refused } from "../Errors.ts";
import { TrackingLinkId } from "../Ids.ts";
import { Slug } from "../Text.ts";
import {
  FollowedLink,
  TrackingLinkFilter,
  TrackingLinkIncome,
  TrackingLinkInput,
  TrackingLinks,
  TrackingLinkUse,
  TrackingLinkView,
} from "../TrackingLinks.ts";
import { AreaOfStaff, NeedsOfStaff, OnWebsites, StaffAccess, StaffIdentity, VisitorAccess } from "./Access.ts";

const error = [Refused, NotFound];
const params = { id: TrackingLinkId };

/** The links that count who follows them, for staff. */
export class StaffTrackingLinksApi extends HttpApiGroup.make("staffTrackingLinks")
  .add(
    /** The links, the newest first, with how many people followed each and what they ordered then. */
    HttpApiEndpoint.get("list", "/tracking-links", { query: TrackingLinkFilter, success: TrackingLinks, error }),
    /** What the links of the same part of the list have brought in. Those without an order are left out. */
    HttpApiEndpoint.get("incomes", "/tracking-link-incomes", {
      query: TrackingLinkFilter,
      success: Schema.Array(TrackingLinkIncome),
      error,
    }).annotate(NeedsOfStaff, "reports.promotions"),
    /** Adds a link to any page. Whoever follows it goes there, with the code of its promotion in the cart. */
    HttpApiEndpoint.post("add", "/tracking-links", {
      payload: TrackingLinkInput,
      success: TrackingLinkId,
      error,
    }).annotate(NeedsOfStaff, "catalog.change"),
    /** A link, with what it has counted. */
    HttpApiEndpoint.get("get", "/tracking-links/:id", { params, success: TrackingLinkView, error }),
    /** What came of a link: when it was followed, what was ordered then, and what that brought in. */
    HttpApiEndpoint.get("use", "/tracking-links/:id/use", { params, success: TrackingLinkUse, error }).annotate(
      NeedsOfStaff,
      "reports.promotions",
    ),
    /** Changes a link. What it has counted stays. Under another address, it is not found under the old one any more. */
    HttpApiEndpoint.put("edit", "/tracking-links/:id", { params, payload: TrackingLinkInput, error }).annotate(
      NeedsOfStaff,
      "catalog.change",
    ),
    /** Deletes a link with everything that it has counted. The orders stay as they are. */
    HttpApiEndpoint.delete("remove", "/tracking-links/:id", { params, error }).annotate(NeedsOfStaff, "catalog.delete"),
  )
  .annotate(AreaOfStaff, "catalog")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}

/** The links that count who follows them, for the visitors who do. */
export class TrackingLinksApi extends HttpApiGroup.make("trackingLinks")
  .add(
    /**
     * Notes that somebody follows a link, and answers where it leads. What they order in the days after that counts for
     * it if the order names it.
     */
    HttpApiEndpoint.post("follow", "/tracking-links/:slug/visits", {
      params: { slug: Slug },
      success: FollowedLink,
      error,
    }),
    /** Notes that somebody who has followed a link puts something into the cart. */
    HttpApiEndpoint.post("begin", "/tracking-links/:slug/carts", { params: { slug: Slug }, error }),
  )
  .annotate(OnWebsites, true)
  .middleware(VisitorAccess) {}
