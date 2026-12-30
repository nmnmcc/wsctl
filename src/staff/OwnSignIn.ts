/** How whoever works here signs in. */
import { UiHttpApi } from "effect/ui";

import { queries } from "./Client.ts";

export class GetSignIn extends UiHttpApi.QueryService<GetSignIn>()("staff/GetSignIn", {
  ...queries,
  group: "staffSignIn",
  endpoint: "signIn",
}) {}
