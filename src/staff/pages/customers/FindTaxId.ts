/** What a tax authority says of a number that somebody is entering. */
import { UiHttpApi } from "effect/ui";

import { queries } from "../../Client.ts";

export class FindTaxId extends UiHttpApi.QueryService<FindTaxId>()("staff/FindTaxId", {
  ...queries,
  group: "customers",
  endpoint: "findTaxId",
}) {}
