import { UiHttpApi } from "effect/ui";

import { queries } from "../../Client.ts";

/** Something that the operator has paid, for its page and for the form that enters another one like it. */
export class GetExpense extends UiHttpApi.QueryService<GetExpense>()("staff/GetExpense", {
  ...queries,
  group: "expenses",
  endpoint: "expense",
}) {}
