/** That something in the settings is saved and does not hold yet. It stays in view on each of their pages until it is published. */
import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Icon } from "#components/Icon";
import { Words } from "#components/Words";

import { draftLabel, GetSetupState } from "./pages/setup/Parts.ts";
import { StaffRoute } from "./routes.ts";
import { Texts } from "./Texts.ts";
import { Visit } from "./Visit.ts";

export const DraftNotice = Html.component({
  name: "DraftNotice",
  props: Schema.Struct({}),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts, visit: Visit, words: Words },
  queries: { state: { query: GetSetupState, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { versions } = texts.setup;
      const { drafts } = Option.getOrElse(AsyncResult.value(h.queries.state), () => ({ drafts: 0 }));
      const count = words.format.count(drafts);
      return h.div.class("as-is").children(
        drafts > 0 &&
          h.aside
            .class("notice notice-warn draft-notice")
            .attr("aria-label", versions.unused(count))
            .children(
              Icon(h, "edit"),
              h.p(versions.unused(count)),
              LinkButton(h, { label: draftLabel(texts, visit.may, count), href: StaffRoute.SettingsDraft.href() }),
            ),
      );
    },
  })
  .pipe(Component.provide(GetSetupState.layer));
