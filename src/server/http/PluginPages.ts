import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { CurrentCustomer, CurrentStaff } from "#domain/api/Access";
import { Api } from "#domain/api/Api";

import * as PluginPages from "../PluginPages.ts";
import { confirm } from "./Access.ts";
import { explained, wished } from "./Elsewhere.ts";

export const PluginPagesLive = HttpApiBuilder.group(Api, "pluginPages", (handlers) =>
  handlers.handleAll({
    list: () => Effect.flatMap(CurrentStaff, ({ session }) => PluginPages.forStaff(session.permissions)),
    get: ({ params: { page }, query: { about } }) =>
      Effect.flatMap(CurrentStaff, ({ session }) => explained(PluginPages.showStaff(session, page, about))),
    do: ({ params: { deed, page }, payload: order, query: { about } }) =>
      Effect.flatMap(CurrentStaff, ({ session }) =>
        explained(PluginPages.doStaff({ session, page, about, deed, order }, confirm)),
      ),
  }),
);

export const OwnPluginPagesLive = HttpApiBuilder.group(Api, "ownPluginPages", (handlers) =>
  handlers.handleAll({
    list: () => Effect.flatMap(CurrentCustomer, ({ session }) => PluginPages.forCustomer(session)),
    get: ({ params: { page }, query: { about } }) =>
      wished(() => Effect.flatMap(CurrentCustomer, ({ session }) => PluginPages.showCustomer(session, page, about))),
    do: ({ params: { deed, page }, payload: order, query: { about } }) =>
      wished(() =>
        Effect.flatMap(CurrentCustomer, ({ session }) =>
          PluginPages.doCustomer({ session, page, about, deed, order }, confirm),
        ),
      ),
  }),
);
