/** The orders of customers, for staff. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { Consequences } from "../Consequences.ts";
import { MadeWithdrawal, NotedParts, NotedStatement, OrderWithdrawalView } from "../ContractWithdrawals.ts";
import { Forbidden, NotFound, Refused } from "../Errors.ts";
import { OrderId } from "../Ids.ts";
import {
  Acceptance,
  Attribution,
  Labelling,
  NameInOrder,
  OrderCounts,
  OrderCountsFilter,
  OrderLabelsInput,
  OrderLabelView,
  OrderSequence,
  OrdersInFile,
  Refusal,
  StaffOrderEntry,
  StaffOrderFilter,
  StaffOrderView,
} from "../Orders.ts";
import { Refusals, some } from "../Several.ts";
import { AreaOfStaff, NeedsOfStaff, StaffAccess, StaffIdentity, TakesAway } from "./Access.ts";

const error = [Refused, NotFound];
const params = { id: OrderId };
const orders = some(OrderId);
const csv = HttpApiSchema.StreamUint8Array({ contentType: "text/csv" });
/** What is done to each of several orders. Those that were refused are left as they were. */
const several = { success: Refusals(OrderId), error };

export class StaffOrdersApi extends HttpApiGroup.make("staffOrders")
  .add(
    /** The orders, the newest first unless another order is asked for. */
    HttpApiEndpoint.get("list", "/orders", {
      query: StaffOrderFilter,
      success: OrderSequence.Part(StaffOrderEntry),
      error,
    }),
    /** How many orders match in each part of the list. */
    HttpApiEndpoint.get("counts", "/order-counts", { query: OrderCountsFilter, success: OrderCounts, error }),
    /** Some orders, or all that match, for a spreadsheet, in the language of whoever asks. */
    HttpApiEndpoint.get("file", "/order-file", { query: OrdersInFile, success: csv, error }).annotate(
      TakesAway,
      "orders",
    ),
    /**
     * An order, with what still waits to be set up, its affiliate, its label, and the address from which it was
     * placed.
     */
    HttpApiEndpoint.get("get", "/orders/:id", { params, success: StaffOrderView, error }),
    /** Asks registries and name servers about the names in the order, which can take some seconds. */
    HttpApiEndpoint.get("names", "/orders/:id/names", { params, success: Schema.Array(NameInOrder), error }),
    /** Sets up what waits for the order to be accepted. */
    HttpApiEndpoint.post("accept", "/orders/:id/acceptance", { params, payload: Acceptance, error }).annotate(
      NeedsOfStaff,
      "orders.change",
    ),
    /**
     * Asks the service again that looks for fraud, which answers within some seconds. An order that waits goes on if the
     * service finds nothing now. There has to be an earlier question about it.
     */
    HttpApiEndpoint.post("assess", "/orders/:id/assessment", { params, error }).annotate(NeedsOfStaff, "orders.change"),
    /**
     * Has everything in the order tried again now that a panel or a registrar could not do, whether wsctl has given it up or
     * waits for its next try.
     */
    HttpApiEndpoint.post("tryAgain", "/orders/:id/retry", { params, error }).annotate(
      NeedsOfStaff,
      "services.commands",
    ),
    /**
     * Cancels the order or marks it as fraud, with what was not set up yet, and says what becomes of what was paid. To give
     * that back needs `billing.refunds` too, and to have what runs deleted `services.commands`.
     */
    HttpApiEndpoint.post("refuse", "/orders/:id/refusal", {
      params,
      payload: Refusal,
      error: [...error, Forbidden],
    }).annotate(NeedsOfStaff, "orders.change"),
    /** What its customer can withdraw from as a private one, and what goes back for the parts that are meant. */
    HttpApiEndpoint.get("withdrawal", "/orders/:id/withdrawal", {
      params,
      query: NotedParts,
      success: OrderWithdrawalView,
      error,
    }),
    /**
     * Writes down a withdrawal that has reached staff in another way than on the pages, such as a letter. The same follows
     * from it. Staff judge whether it came in time. As money goes back and what runs is deleted, it needs `billing.refunds`
     * and `services.commands` too.
     */
    HttpApiEndpoint.post("noteWithdrawal", "/orders/:id/withdrawal", {
      params,
      payload: NotedStatement,
      success: MadeWithdrawal,
      error: [...error, Forbidden],
    }).annotate(NeedsOfStaff, "orders.change"),
    /** Has the order wait for staff again. What was withdrawn with it is invoiced again if it is not paid. */
    HttpApiEndpoint.post("reopen", "/orders/:id/reopening", { params, error }).annotate(NeedsOfStaff, "orders.change"),
    /** Deletes an order that was withdrawn, with what never ran. */
    HttpApiEndpoint.delete("remove", "/orders/:id", { params, error }).annotate(NeedsOfStaff, "orders.delete"),
    /** Gives the order a label, or takes its label away. A label is for orders of one status. */
    HttpApiEndpoint.put("label", "/orders/:id/label", { params, payload: Labelling, error }).annotate(
      NeedsOfStaff,
      "orders.change",
    ),
    /** Says which affiliate has brought the order, or that none has. */
    HttpApiEndpoint.put("attribute", "/orders/:id/affiliate", { params, payload: Attribution, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),

    /** Accepts several orders, each by itself. The answer has those that were refused. */
    HttpApiEndpoint.post("acceptSeveral", "/order-acceptances", {
      payload: Schema.Struct({ orders }),
      ...several,
    }).annotate(NeedsOfStaff, "orders.change"),
    /** Has several orders tried again, each by itself. The answer has those in which nothing had failed. */
    HttpApiEndpoint.post("trySeveralAgain", "/order-retries", {
      payload: Schema.Struct({ orders }),
      ...several,
    }).annotate(NeedsOfStaff, "services.commands"),
    /** Refuses several orders, each by itself. The answer has those for which that was not possible. */
    HttpApiEndpoint.post("refuseSeveral", "/order-refusals", {
      payload: Schema.Struct({ orders, ...Refusal.fields }),
      ...several,
      error: [...error, Forbidden],
    }).annotate(NeedsOfStaff, "orders.change"),
    /**
     * Says what refusing orders would bring with it: which credit notes and mails there would be, and which invoices
     * would be withdrawn. It changes nothing.
     */
    HttpApiEndpoint.post("foreseeRefusal", "/order-refusals/consequences", {
      payload: Schema.Struct({ orders, ...Refusal.fields }),
      success: Consequences,
      error: [...error, Forbidden],
    }).annotate(NeedsOfStaff, "orders.change"),
    /** Deletes several orders that were withdrawn, each by itself. The answer has those that were refused. */
    HttpApiEndpoint.post("removeSeveral", "/order-removals", {
      payload: Schema.Struct({ orders }),
      ...several,
    }).annotate(NeedsOfStaff, "orders.delete"),

    /**
     * Gives several orders a label, or takes theirs away, each by itself. A label is for orders of one status. The answer
     * has those that were refused.
     */
    HttpApiEndpoint.post("labelSeveral", "/order-labellings", {
      payload: Schema.Struct({ orders, ...Labelling.fields }),
      ...several,
    }).annotate(NeedsOfStaff, "orders.change"),

    /** The labels that orders can have, in their order. */
    HttpApiEndpoint.get("labels", "/order-labels", { success: Schema.Array(OrderLabelView), error }),
    /**
     * Adds, changes, arranges and deletes the labels that orders can have. Whoever deletes any needs to be allowed to
     * delete what belongs to the settings. An order loses a label that is for another status from now on.
     */
    HttpApiEndpoint.put("saveLabels", "/order-labels", { payload: OrderLabelsInput, error }).annotate(
      NeedsOfStaff,
      "settings.change",
    ),
  )
  .annotate(AreaOfStaff, "orders")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
