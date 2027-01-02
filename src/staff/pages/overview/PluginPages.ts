/** The pages that plugins bring, as far as an administrator may see them. */
import { Array, Schema } from "effect";
import { Html } from "effect/ui/html";

import { Lines } from "#components/Lines";
import { Page } from "#components/Page";
import { pagesIn } from "#components/PluginPages";
import { Head } from "#components/Record";
import { Empty } from "#components/Show";
import { Words } from "#components/Words";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

export const PluginPages = Html.component({
  name: "PluginPages",
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { texts, visit, words } = h.reads;
    const pages = pagesIn(visit.site);
    return Page(h, {
      props: { title: texts.titles.PluginPages },
      view: (page) =>
        h.section.class("stack stack-l").children(
          Head(h, { title: page.title(h.h1) }),
          Array.isReadonlyArrayEmpty(pages)
            ? Empty(h, {
                text: texts.setup.plugins.noPages,
                add: visit.sees("Plugins")
                  ? { label: texts.titles.Plugins, href: StaffRoute.Plugins.href(), look: "side" }
                  : null,
              })
            : Lines(
                h,
                null,
                Array.map(pages, ({ about, name, title }) => ({
                  key: name,
                  name: words.translate(title),
                  href: StaffRoute.PluginPage.href({ params: { name } }),
                  about: words.translate(about),
                })),
              ),
        ),
    });
  },
});
