/** A page that a plugin brings. */
import { Array, Option, Schema } from "effect";
import { Html } from "effect/ui/html";

import { Missing } from "#components/Missing";
import { pagesIn } from "#components/PluginPages";

import { PluginSurface } from "../../PluginPages.ts";
import { CustomerRoute } from "../../routes.ts";
import { Visit } from "../../Visit.ts";

export const PluginPage = Html.component({
  name: "PluginPage",
  props: Schema.Struct({ route: CustomerRoute.subset(["PluginPage"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { visit: Visit },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { route } = h.props;
    return Option.match(
      Array.findFirst(pagesIn(h.reads.visit.site), ({ name }) => name === route.params.name),
      {
        onNone: () => Missing(h, {}),
        onSome: (page) =>
          PluginSurface(h, {
            props: { page, about: null, at: CustomerRoute.print(route), front: route.search.plugin },
          }),
      },
    );
  },
});
