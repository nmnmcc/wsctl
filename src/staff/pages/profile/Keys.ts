/** The keys of whoever is signed in, as the pages about them ask for them. */
import { UiHttpApi } from "effect/ui";

import { queries } from "../../Client.ts";

export const group = "staffSignIn";

export class ListOwnKeys extends UiHttpApi.QueryService<ListOwnKeys>()("staff/ListOwnKeys", {
  ...queries,
  group,
  endpoint: "keys",
}) {}
