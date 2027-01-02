/** The pages and sections that plugins bring, among the pages for staff. */
import { Array, Effect, Schema } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { askedFor, Brought, DoPluginDeed, Placed, ReadPluginPage, sectionsOn } from "#components/PluginPages";
import { Rights } from "#components/Rights";
import { Words } from "#components/Words";
import type { RecordId, Related } from "#domain/Matter";
import type { Holder } from "#domain/PluginPages";
import type { SiteView } from "#domain/Site";

import { StaffClient, StaffQuestions } from "./Client.ts";
import { pageOf, type Reader } from "./Links.ts";
import { StaffRoute } from "./routes.ts";
import { Visit } from "./Visit.ts";

const askingFor = (about: RecordId | null) => (about === null ? {} : { about });

const asking = ReadPluginPage.toLayer(
  Effect.map(
    StaffQuestions,
    ({ pluginPages }) =>
      ({ about, page }) =>
        pluginPages.get({ params: { page }, query: askingFor(about) }).pipe(HttpApiClientError.wrap),
  ),
);

const doing = DoPluginDeed.toLayer(
  Effect.map(
    StaffClient,
    ({ pluginPages }) =>
      ({ about, deed, page, row, settings }) =>
        pluginPages
          .do({ params: { page, deed }, query: askingFor(about), payload: { row, settings } })
          .pipe(HttpApiClientError.wrap),
  ),
);

/** A record leads to its page whoever may open that. */
const leading =
  ({ sees }: Reader) =>
  (record: Related) => {
    const { href, tag } = pageOf(record);
    return sees(tag) ? href : null;
  };

/** One of them: a page of its own, or a section on the page of a record. */
export const PluginSurface = Html.component({
  name: "PluginSurface",
  props: Placed,
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, rights: Rights, visit: Visit },
  queries: { content: { query: ReadPluginPage, args: ({ props }) => askedFor(props) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { rights, visit, words } = h.reads;
      return Brought(h, { rights, words, site: visit.site, hrefOf: leading(visit) }, h.props, h.queries.content);
    },
  })
  .pipe(Component.provide([asking, doing]));

/** What plugins add to the page of a record, which stands at its end. */
export const PluginSections = <M>(
  h: Html.H<M>,
  { site }: { readonly site: SiteView },
  { _tag, id }: Holder,
  route: StaffRoute & { readonly search: { readonly plugin?: string | undefined } },
) =>
  Array.map(sectionsOn(site, _tag), (page) =>
    PluginSurface(h, {
      key: page.name,
      props: { page, about: id, at: StaffRoute.print(route), front: route.search.plugin },
    }),
  );
