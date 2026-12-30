/** Opens the pages for customers, be it again after a maintenance or for the first time. */
import { Schema } from "effect";
import { UiHttpApi } from "effect/ui";

import * as Action from "#components/Action";

import { commands } from "../../Client.ts";

export class OpenSite extends UiHttpApi.CommandService<OpenSite>()("staff/OpenSite", {
  ...commands,
  group: "setup",
  endpoint: "openSite",
}) {}

export const OpenButton = Action.make("OpenButton", Schema.Null, { command: OpenSite, args: () => ({}) });
