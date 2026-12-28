/** What private customers can withdraw from, wherever a page tells of it. */
import { UiHttpApi } from "effect/ui";

import { mayAccess } from "#domain/Access";
import type { CustomerVisit } from "#domain/Site";

import { queries } from "../../Client.ts";

export class ListWithdrawals extends UiHttpApi.QueryService<ListWithdrawals>()("customer/ListWithdrawals", {
  ...queries,
  group: "orders",
  endpoint: "withdrawals",
}) {}

/** Nobody is asked where the operator grants no such right, or who may not see all orders of the account. */
export const listing = ({ session, site }: CustomerVisit) =>
  site.withdrawals && session !== null && mayAccess(session, "orders") && mayAccess(session, "whole") ? {} : undefined;
