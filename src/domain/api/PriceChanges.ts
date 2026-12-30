/** New prices, for the store and for the services and domains of many customers at once. */
import { Schema, Struct } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { NotFound, Refused } from "../Errors.ts";
import { PriceChangeId } from "../Ids.ts";
import { Page } from "../Page.ts";
import {
  GuaranteedPrice,
  GuaranteedPriceFilter,
  PriceChangeChoices,
  PriceChangeCounts,
  PriceChangeDraft,
  PriceChangeEntry,
  PriceChangeFilter,
  PriceChangeOrder,
  PriceChangePreview,
  PriceChangeQuestion,
  PriceChangeSelection,
  PriceChangeShare,
  PriceChangeView,
  PricedItem,
  RepricedEntry,
  RepricedFilter,
} from "../PriceChanges.ts";
import { AreaOfStaff, NeedsOfStaff, StaffAccess, StaffIdentity } from "./Access.ts";

const error = [Refused, NotFound];
const params = { id: PriceChangeId };

export class PriceChangesApi extends HttpApiGroup.make("priceChanges")
  .add(
    /** The changes of prices, the newest first. */
    HttpApiEndpoint.get("list", "/price-changes", {
      query: PriceChangeFilter,
      success: Page(PriceChangeEntry),
      error,
    }),
    /** How many changes of prices there are in each state. */
    HttpApiEndpoint.get("counts", "/price-change-counts", {
      query: Schema.Struct(Struct.omit(PriceChangeSelection.fields, ["state"])),
      success: PriceChangeCounts,
      error,
    }),
    /** A change of prices: what becomes of which price, when it counts, and what became of the mails about it. */
    HttpApiEndpoint.get("get", "/price-changes/:id", { params, success: PriceChangeView, error }),
    /** The services and domains that a change is for, each with its price before and after. */
    HttpApiEndpoint.get("items", "/price-changes/:id/items", {
      params,
      query: RepricedFilter.fields,
      success: Page(RepricedEntry),
      error,
    }),
    /** The services and domains whose price is guaranteed today, each with the last day on which that is so. */
    HttpApiEndpoint.get("guaranteed", "/guaranteed-prices", {
      query: GuaranteedPriceFilter,
      success: Page(GuaranteedPrice),
      error,
    }),
    /** What prices can be changed for, and how early customers are told. */
    HttpApiEndpoint.get("choices", "/price-change-choices", { success: PriceChangeChoices, error }),
    /** Says what a change of prices would do, and what keeps its price for which reason. Nothing is changed. */
    HttpApiEndpoint.post("preview", "/price-changes/preview", {
      payload: PriceChangeQuestion,
      success: PriceChangePreview,
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /** Names what a number in such a preview stands for, up to 100 services or domains. */
    HttpApiEndpoint.post("share", "/price-changes/preview/items", {
      payload: PriceChangeShare,
      success: Schema.Array(PricedItem),
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /** Keeps a change without planning it. Nobody is told, and no price changes. */
    HttpApiEndpoint.post("addDraft", "/price-changes/drafts", {
      payload: PriceChangeDraft,
      success: PriceChangeId,
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /** Changes a draft, which stays one. */
    HttpApiEndpoint.put("editDraft", "/price-changes/drafts/:id", {
      params,
      payload: PriceChangeDraft,
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /** Deletes a draft. A change that was planned is withdrawn instead. */
    HttpApiEndpoint.delete("removeDraft", "/price-changes/drafts/:id", { params, error }).annotate(
      NeedsOfStaff,
      "services.change",
    ),
    /**
     * Plans a change. Each service and domain is invoiced at the new price for every period that begins on the day of
     * the change or later, and the store has the new prices on that day.
     */
    HttpApiEndpoint.post("plan", "/price-changes", {
      payload: PriceChangeOrder,
      success: PriceChangeId,
      error,
    }).annotate(NeedsOfStaff, "services.change"),
    /**
     * Plans a draft, or gives a change that has not begun other terms, as if it were planned today. Customers who were told of it are told
     * again, so that it needs a new notice then.
     */
    HttpApiEndpoint.put("edit", "/price-changes/:id", { params, payload: PriceChangeOrder, error }).annotate(
      NeedsOfStaff,
      "services.change",
    ),
    /** Withdraws a change that has not begun: its day has not come, and nobody was invoiced at a new price. */
    HttpApiEndpoint.post("withdraw", "/price-changes/:id/withdrawal", { params, error }).annotate(
      NeedsOfStaff,
      "services.change",
    ),
  )
  .annotate(AreaOfStaff, "services")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
