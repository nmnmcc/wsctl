/** Who would get a mail, said while one chooses. */
import { Schema } from "effect";
import { UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Icon } from "#components/Icon";
import { Loaded } from "#components/Loaded";
import { BareNotice, Notice } from "#components/Show";
import { Words } from "#components/Words";
import { Meant } from "#domain/Mailings";

import { queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class CountMailing extends UiHttpApi.QueryService<CountMailing>()("staff/CountMailing", {
  ...queries,
  group: "mailings",
  endpoint: "count",
}) {}

/** The page with it provides this. */
export const countLayer = CountMailing.layer;

export const Reached = Html.component({
  name: "Reached",
  props: Schema.Struct({ meant: Meant }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    reach: {
      query: CountMailing,
      args: ({ props: { meant } }) => ({ payload: meant }),
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { texts, words } = h.reads;
    const { mailing: own } = texts.customers;
    const { count, list } = words.format;
    return h.div
      .attr("role", "status")
      .children(
        Loaded(h, words, h.queries.reach, ({ customers, names }) =>
          customers === 0
            ? Notice(h, "warn", h.span(own.nobody))
            : BareNotice(h, "info").children(
                Icon(h, "team"),
                h.span(
                  h.strong(own.reach(count(customers))),
                  " ",
                  customers > names.length ? own.amongThem(list(names)) : list(names),
                ),
              ),
        ),
      );
  },
});
