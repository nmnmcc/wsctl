/** Why somebody whom another program of the operator has sent here cannot sign in there. */
import { Schema } from "effect";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Page } from "#components/Page";
import { Notice } from "#components/Show";
import type { Obstacle } from "#domain/Applications";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";

/** What went wrong and who can do something about it. A question that is over is only asked once more. */
export const Stopped = <M>(
  h: Html.H<M>,
  { account: { consent: own }, titles }: CustomerTexts,
  why: Obstacle | "expired",
) =>
  h.div
    .class("stack")
    .children(
      Notice(h, "bad", own.stopped[why]),
      h.p(why === "expired" ? own.begin : own.unsettled),
      h.div(LinkButton(h, { label: titles.Home, href: CustomerRoute.Home.href() })),
    );

export const ConsentStopped = Html.component({
  name: "ConsentStopped",
  props: Schema.Struct({ route: CustomerRoute.subset(["ConsentStopped"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { texts } = h.reads;
    return Page(h, {
      props: { title: texts.titles.ConsentStopped, isPrivate: true },
      view: (page) => h.section.class("stack").children(page.title(h.h1), Stopped(h, texts, h.props.route.search.why)),
    });
  },
});
