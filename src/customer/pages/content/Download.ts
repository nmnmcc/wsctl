/** A file with its versions, and what is new in each of them. A mail about a new version leads there. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Loaded, LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Pager } from "#components/Pager";
import { foreign, Prose } from "#components/Prose";
import { Head, Part } from "#components/Record";
import { Day } from "#components/Show";
import { Words } from "#components/Words";
import type { VersionView } from "#domain/Downloads";
import { addressIn } from "#domain/Site";

import { addresses, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Feed } from "./Feed.ts";
import { SectionPath, sizeOf } from "./Sections.ts";

class ReadDownload extends UiHttpApi.QueryService<ReadDownload>()("customer/ReadDownload", {
  ...queries,
  group: "content",
  endpoint: "downloadView",
}) {}
class ListVersions extends UiHttpApi.QueryService<ListVersions>()("customer/ListVersions", {
  ...queries,
  group: "content",
  endpoint: "downloadVersions",
}) {}

export const Download = Html.component({
  name: "Download",
  props: Schema.Struct({ route: CustomerRoute.subset(["Download"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    file: {
      query: ReadDownload,
      args: ({ props: { route }, reads: { words } }) => ({ params: route.params, query: { language: words.language } }),
    },
    versions: {
      query: ListVersions,
      args: ({ props: { route }, reads: { words } }) => ({
        params: route.params,
        query: { ...route.search, language: words.language },
      }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { help: own } = texts.content;
      const { common } = words.messages;
      const { params, search } = h.props.route;
      const fileAt = (version?: VersionView["id"]) =>
        addressIn(visit.site, addresses.content.download({ params, query: version === undefined ? {} : { version } }));

      return LoadedPage(h, words, h.queries.file, ({ body, hasFeed, path, title }) => {
        /** One without a number is known by the file and its day. */
        const nameOf = ({ number }: Pick<VersionView, "number">) =>
          number === null ? title.text : own.version(number);
        return Page(h, {
          props: { title: title.text },
          view: (page) =>
            h.section.class("stack stack-l").children(
              SectionPath(h, h.reads, h.props.route, path),
              Head(h, {
                title: page.title(h.h1.attr("lang", foreign(words, title))),
                about:
                  body.text === ""
                    ? null
                    : h.span.class("written").attr("lang", foreign(words, body)).children(body.text),
                actions: [
                  hasFeed &&
                    Feed(h, {
                      props: {
                        href: addressIn(
                          visit.site,
                          addresses.content.downloadFeed({ params, query: { language: words.language } }),
                        ),
                        label: own.versionFeed,
                      },
                    }),
                  LinkButton(h, {
                    href: fileAt(),
                    icon: "download",
                    label: own.download,
                    look: "main",
                  }).attr("rel", "external"),
                ],
              }),
              Part(
                h,
                { title: own.versions },
                Loaded(h, words, h.queries.versions, (versions) =>
                  h.div.class("stack").children(
                    h.ol.class("updates").children(
                      ...Array.map(versions.entries, (version) =>
                        h.li.key(version.id).children(
                          Day(h, words, version.publishedOn),
                          h.h3(nameOf(version)),
                          version.notes.text !== "" &&
                            h.div.attr("lang", foreign(words, version.notes)).children(Prose(h, version.notes.text)),
                          h.p.children(
                            h.a
                              .attrs({
                                href: fileAt(version.id),
                                rel: "external",
                                "aria-label": common.about(own.download, nameOf(version)),
                              })
                              .children(own.download),
                            " ",
                            h.span.class("faint small").children(sizeOf(h.reads, version)),
                          ),
                        ),
                      ),
                    ),
                    Pager(h, search.before, versions, (more) => CustomerRoute.Download.href({ params, search: more })),
                  ),
                ),
              ),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([ReadDownload.layer, ListVersions.layer]));
