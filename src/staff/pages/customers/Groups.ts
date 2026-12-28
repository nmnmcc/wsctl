import { UiHttpApi } from "effect/ui";

import { queries } from "../../Client.ts";

export class ListGroups extends UiHttpApi.QueryService<ListGroups>()("staff/ListCustomerGroups", {
  ...queries,
  group: "customers",
  endpoint: "groups",
}) {}

export class ListGroupSavings extends UiHttpApi.QueryService<ListGroupSavings>()("staff/ListGroupSavings", {
  ...queries,
  group: "customers",
  endpoint: "groupSavings",
}) {}
