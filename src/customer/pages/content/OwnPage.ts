/** A page that the operator has written, with what stands between its texts. */
import { Array, Option, Schema, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Lines } from "#components/Lines";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { beginningOf, foreign, Prose } from "#components/Prose";
import { Head, Part } from "#components/Record";
import { Notice } from "#components/Show";
import { Words } from "#components/Words";
import { PageBlockView } from "#domain/OwnPages";

import { queries } from "../../Client.ts";
import { isOpenTo } from "../../Navigation.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { NetworkBrief } from "../home/NetworkBrief.ts";
import { Contact } from "../support/Contact.ts";
import { DomainsPart, ProductsPart } from "./PageParts.ts";

class ReadPage extends UiHttpApi.QueryService<ReadPage>()("customer/ReadPage", {
  ...queries,
  group: "content",
  endpoint: "page",
}) {}

export const OwnPage = Html.component({
  name: "OwnPage",
  props: Schema.Struct({ route: CustomerRoute.subset(["OwnPage"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    page: {
      query: ReadPage,
      args: ({
        props: {
          route: { params, search },
        },
        reads: { words },
      }) => ({
        params,
        query: { ...Struct.pick(search, ["version"]), language: search.in ?? words.language },
      }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { page: own } = texts.content;
      const { params, search } = h.props.route;
      // Each language has versions of its own, so whoever goes from one to another stays in theirs.
      const inTheirs = Struct.pick(search, ["in"]);
      const dayOf = (one: { readonly publishedAt: Parameters<typeof words.format.dayOf>[0] }) =>
        words.format.day(words.format.dayOf(one.publishedAt));
      return LoadedPage(h, words, h.queries.page, ({ blocks, searchTexts, title, version, versions, ...shown }) => {
        const [newest] = versions;
        const first = Array.findFirst(blocks, PageBlockView.guards.Text);
        const told =
          searchTexts.description ?? Option.getOrNull(Option.map(first, ({ text }) => beginningOf(text.text)));
        return Page(h, {
          props: {
            title: title.text,
            ...(searchTexts.title === null ? {} : { headTitle: searchTexts.title }),
            ...(told === null || told === "" ? {} : { description: told }),
            // Whoever searches for the terms wants those that hold.
            isPrivate: search.version !== undefined,
          },
          view: (page) =>
            h.article.class("stack stack-l").children(
              Head(h, {
                title: page.title(h.h1.class("display").attr("lang", foreign(words, title))),
                // When terms were written is a part of them. A page about the company says nothing of that.
                about: newest !== undefined && own.publishedOn(dayOf(shown)),
              }),
              newest !== undefined &&
                newest.number !== version &&
                Notice(
                  h,
                  "info",
                  h.a
                    .attr("href", CustomerRoute.OwnPage.href({ params, search: inTheirs }))
                    .children(own.newest(dayOf(newest))),
                ),
              ...Array.map(blocks, (block, index) => {
                const key = `${index}`;
                return PageBlockView.match(block, {
                  Text: ({ text }) =>
                    h.div.key(key).class("reading").attr("lang", foreign(words, text)).children(Prose(h, text.text)),
                  Products: ({ group }) => ProductsPart(h, { key, props: { group, isCompared: false } }),
                  Comparison: ({ group }) => ProductsPart(h, { key, props: { group, isCompared: true } }),
                  Domains: () => isOpenTo("DomainSearch", visit.session, visit.site) && DomainsPart(h, { key }),
                  Status: () => isOpenTo("Status", visit.session, visit.site) && NetworkBrief(h, { key }),
                  Contact: ({ departmentId }) => Contact(h, { key, props: { departmentId } }),
                });
              }),
              versions.length > 1 &&
                Part(
                  h,
                  { title: own.versions },
                  Lines(
                    h,
                    own.versions,
                    Array.map(versions, (one) => ({
                      key: `${one.number}`,
                      name: `${texts.content.help.version(words.format.number(one.number))} · ${dayOf(one)}`,
                      href: CustomerRoute.OwnPage.href({ params, search: { ...inTheirs, version: one.number } }),
                      isCurrent: one.number === version,
                    })),
                  ),
                ),
            ),
        });
      });
    },
  })
  .pipe(Component.provide(ReadPage.layer));
