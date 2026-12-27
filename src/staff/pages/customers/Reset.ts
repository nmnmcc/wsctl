/** Sends somebody a link with which they choose a new password: what callers ask for most. */
import { UiHttpApi } from "effect/ui";

import type { UserId } from "#domain/Ids";

import { commands } from "../../Client.ts";

export class SendReset extends UiHttpApi.CommandService<SendReset>()("staff/SendUserReset", {
  ...commands,
  group: "users",
  endpoint: "sendReset",
}) {}

export const resetting = {
  command: SendReset,
  needs: "customers.access",
  args: (id: UserId) => ({ params: { id } }),
} as const;
