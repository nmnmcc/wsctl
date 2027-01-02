/** The orders of the account. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import {
  MadeWithdrawal,
  OrderWithdrawalView,
  SomeParts,
  WithdrawalOverview,
  WithdrawalStatement,
} from "../ContractWithdrawals.ts";
import { NotFound, Refused, TooMany } from "../Errors.ts";
import { OrderId, ProductId } from "../Ids.ts";
import {
  OrderEntry,
  OrderFilter,
  OrderNotes,
  OrderSelection,
  OrderSummary,
  OrderView,
  Placed,
  Placement,
  RenewalOrder,
} from "../Orders.ts";
import { PaidOrder } from "../Others.ts";
import { OwnCart } from "../OwnCart.ts";
import { Page } from "../Page.ts";
import { Awaited, OwnWait } from "../StockWaits.ts";
import {
  AreaOfCustomer,
  CustomerAccess,
  CustomerIdentity,
  CustomerInPerson,
  HumanCheck,
  NeedsOfCustomer,
  OnWebsites,
  ProvenHuman,
} from "./Access.ts";

const error = [Refused, NotFound];
const limited = [...error, TooMany];
const params = { id: OrderId };
const product = { id: ProductId };
const csv = HttpApiSchema.StreamUint8Array({ contentType: "text/csv" });

export class OrdersApi extends HttpApiGroup.make("orders")
  .add(
    /** The orders of the account, the newest first. A change of a running service is one too. */
    HttpApiEndpoint.get("list", "/orders", { query: OrderFilter, success: Page(OrderEntry), error }),
    /** How many orders the account has in each part of that list, and the services and domains that they can be for. */
    HttpApiEndpoint.get("summary", "/orders/summary", { success: OrderSummary, error }),
    /** The orders of the account as a file for a spreadsheet. */
    HttpApiEndpoint.get("file", "/orders/file", { query: OrderSelection, success: csv, error }),
    /** Orders what is in the cart, and answers with the invoice to pay. */
    HttpApiEndpoint.post("place", "/orders", { payload: Placement, success: Placed, error: limited })
      .annotate(OnWebsites, true)
      .middleware(HumanCheck)
      .annotate(ProvenHuman, ["checkout"])
      .annotate(NeedsOfCustomer, "orders"),
    /**
     * Orders the renewal of domains and services of the account before they are invoiced, and answers with the invoice
     * to pay. A renewal of a domain that is invoiced already is billed by the order instead.
     */
    HttpApiEndpoint.post("renew", "/renewals", { payload: RenewalOrder, success: Placed, error: limited }).annotate(
      NeedsOfCustomer,
      "orders",
    ),
    /**
     * What the person who is signed in has in the cart. It is the same on all devices and in all their accounts, and is
     * forgotten 90 days after its last change.
     */
    HttpApiEndpoint.get("cart", "/cart", { success: OwnCart, error })
      .annotate(OnWebsites, true)
      .middleware(CustomerInPerson)
      .annotate(NeedsOfCustomer, "orders"),
    /**
     * Keeps this as what the person who is signed in has in the cart, instead of what was in it. An order takes what is
     * ordered out of it by itself.
     */
    HttpApiEndpoint.put("keepCart", "/cart", { payload: OwnCart, error })
      .annotate(OnWebsites, true)
      .middleware(CustomerInPerson)
      .annotate(NeedsOfCustomer, "orders"),
    /** What the account waits for of a product that is sold out, or what is kept for it. `null` if it does not wait. */
    HttpApiEndpoint.get("stockWait", "/stock-waits/:id", {
      params: product,
      success: Schema.NullOr(OwnWait),
      error,
    }).annotate(NeedsOfCustomer, "orders"),
    /**
     * Has the account wait for a product that is sold out. Once there is enough of it, it is kept for a day for those who
     * have waited longest, who are told by mail. Whoever waits already keeps the place.
     */
    HttpApiEndpoint.put("awaitStock", "/stock-waits/:id", { params: product, payload: Awaited, error }).annotate(
      NeedsOfCustomer,
      "orders",
    ),
    /** Has the account wait no longer. What was kept for it is there for others. */
    HttpApiEndpoint.delete("forgoStock", "/stock-waits/:id", { params: product, error }).annotate(
      NeedsOfCustomer,
      "orders",
    ),
    /** An order. */
    HttpApiEndpoint.get("get", "/orders/:id", { params, success: OrderView, error }).annotate(OnWebsites, true),
    /** Changes what the customer has said about an order that nobody has dealt with yet. */
    HttpApiEndpoint.put("note", "/orders/:id/notes", { params, payload: OrderNotes, error }).annotate(
      NeedsOfCustomer,
      "orders",
    ),
    /** Cancels an order together with its invoice, as long as nothing of it is paid, set up or on its way. */
    HttpApiEndpoint.post("cancel", "/orders/:id/cancellation", { params, error }).annotate(NeedsOfCustomer, "orders"),
    /** What the customer can withdraw from as a private one, and what they have withdrawn from. */
    HttpApiEndpoint.get("withdrawals", "/withdrawals", { success: WithdrawalOverview, error }),
    /**
     * What can be withdrawn from in an order, until when, and what goes back for the parts that are meant. It is
     * `NotFound` if the operator grants no such right for it.
     */
    HttpApiEndpoint.get("withdrawal", "/orders/:id/withdrawal", {
      params,
      query: SomeParts,
      success: OrderWithdrawalView,
      error,
    }),
    /**
     * Withdraws from the contract, or from some parts of it. What runs ends at once, for which a member of the account
     * needs what each part says as well. What was paid goes back the way it came, less what was used if the customer had
     * asked for it to begin. What came by a transfer becomes credit, and `requestPayout` has that sent to a bank account. A
     * mail acknowledges what was said, and when. Staff write down what a customer has told them with a call of their own.
     */
    HttpApiEndpoint.post("withdraw", "/orders/:id/withdrawal", {
      params,
      payload: WithdrawalStatement,
      success: MadeWithdrawal,
      error: limited,
    })
      .annotate(NeedsOfCustomer, "orders")
      .middleware(CustomerInPerson),
    /**
     * Asks for an order to begin that waits until its customer cannot withdraw from it any more. They pay from then on for
     * what they have had if they withdraw, and cannot withdraw from what was carried out in full.
     */
    HttpApiEndpoint.post("beginNow", "/orders/:id/beginning", { params, error }).annotate(NeedsOfCustomer, "orders"),
    /**
     * Answers which orders were paid and not told of yet, and counts them as told. The scripts of the operator measure
     * with that what an advertisement has brought.
     */
    HttpApiEndpoint.post("tellPaid", "/orders/paid", { success: Schema.Array(PaidOrder), error }).annotate(
      NeedsOfCustomer,
      "orders",
    ),
  )
  .annotate(AreaOfCustomer, "orders")
  .middleware(CustomerAccess)
  .middleware(CustomerIdentity) {}
