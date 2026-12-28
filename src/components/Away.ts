/**
 * What somebody reads in place of every page while wsctl can make none. Nothing runs on it and nothing is asked for it,
 * so it needs no more than what is given to it.
 */
import { Schema } from "effect";
import { Head } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";

import { Language } from "#domain/Language";
import { Mode } from "#domain/Site";

import { LinkButton } from "./Button.ts";
import { CustomerEntrance, StaffEntrance } from "./Entrance.ts";

export const Away = Html.component({
  name: "Away",
  props: Schema.Struct({
    language: Language,
    mode: Mode,
    /** Whose page it is, or nobody's if it is one for staff. */
    company: Schema.NullOr(Schema.Struct({ name: Schema.String, corners: Schema.String })),
    title: Schema.String,
    /** Where whoever runs wsctl finds out more. */
    hint: Schema.NullOr(Schema.String),
    retry: Schema.String,
  }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { company, hint, retry, title } = h.props;
    return h.div.class("entrance").children(
      company === null ? StaffEntrance(h) : CustomerEntrance(h, { company: company.name, href: "" }),
      h.div.class("entrance-page").children(
        h.main
          .class("content")
          .attr("id", "content")
          .children(
            h.h1(title),
            hint !== null && h.p(hint),
            // An empty address is the one of the page itself.
            LinkButton(h, { href: "", label: retry, look: "main" }),
          ),
      ),
    );
  },
  head: ({ props: { company, language, mode, title } }) => [
    Head.title(company === null ? title : `${title} · ${company.name}`),
    HtmlHead.lang(language),
    HtmlHead.htmlData("data-mode", mode),
    ...(company === null ? [] : [HtmlHead.htmlData("data-corners", company.corners)]),
  ],
});
