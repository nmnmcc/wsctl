import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import { inquiry, operation } from "../Operation.ts";
import * as Unentered from "../Unentered.ts";

export const UnenteredLive = HttpApiBuilder.group(Api, "unentered", (handlers) =>
  handlers.handleAll({
    find: () => Unentered.view,
    usual: ({ payload }) => inquiry(Unentered.usual(payload)),
    enter: ({ payload }) => Unentered.enter(payload),
    hide: ({ payload }) => operation(Unentered.hide(payload)),
  }),
);
