/** What plugins decide in place of wsctl, and what they have decided. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { DecidedKind, DecidingView, DecisionFilter, DecisionView } from "../Decisions.ts";
import { NotFound, Refused } from "../Errors.ts";
import { RecordId } from "../Matter.ts";
import { Page } from "../Page.ts";
import { AreaOfStaff, NeedsOfStaff, StaffAccess, StaffIdentity } from "./Access.ts";

const error = [Refused, NotFound];

export class DecisionsApi extends HttpApiGroup.make("decisions")
  .add(
    /**
     * Everything that plugins can decide in place of wsctl, such as what a product costs somebody or whether a late fee
     * waits. For each it says which plugins do that, in the order in which they are asked, and how often each has decided it
     * in the last 30 days.
     */
    HttpApiEndpoint.get("points", "/decision-points", { success: Schema.Array(DecidingView), error }).annotate(
      NeedsOfStaff,
      "settings",
    ),
    /** What plugins have decided, the newest first: who has decided what for which customer, why, and what it would have been else. */
    HttpApiEndpoint.get("list", "/decisions", { query: DecisionFilter, success: Page(DecisionView), error }),
    /**
     * What plugins have decided about an order, an invoice, a service or a domain, the newest first, for whoever may see
     * that. What was decided about an order is also told of its invoice.
     */
    HttpApiEndpoint.get("ofRecord", "/decisions/:kind/:id", {
      params: { kind: DecidedKind, id: RecordId },
      success: Schema.Array(DecisionView),
      error,
    }).annotate(NeedsOfStaff, "any"),
  )
  .annotate(AreaOfStaff, "logs")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
