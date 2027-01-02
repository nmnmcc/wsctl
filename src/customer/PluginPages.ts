/** The pages and sections that plugins bring, among the pages for customers. */
import { Array, Effect, Schema } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import {
  askedFor,
  Brought,
  DoPluginDeed,
  type NamedRecord,
  Placed,
  ReadPluginPage,
  sectionsOn,
} from "#components/PluginPages";
import { Rights } from "#components/Rights";
import { Words } from "#components/Words";
import { mayAccess } from "#domain/Access";
import type { RecordId } from "#domain/Matter";
import type { Holder } from "#domain/PluginPages";
import type { CustomerVisit, SiteView } from "#domain/Site";
import { HostName } from "#domain/Text";

import { CustomerClient, CustomerQuestions } from "./Client.ts";
import { CustomerRoute } from "./routes.ts";
import { Visit } from "./Visit.ts";

const askingFor = (about: RecordId | null) => (about === null ? {} : { about });

const asking = ReadPluginPage.toLayer(
  Effect.map(
    CustomerQuestions,
    ({ ownPluginPages }) =>
      ({ about, page }) =>
        ownPluginPages.get({ params: { page }, query: askingFor(about) }).pipe(HttpApiClientError.wrap),
  ),
);

const doing = DoPluginDeed.toLayer(
  Effect.map(
    CustomerClient,
    ({ ownPluginPages }) =>
      ({ about, deed, page, row, settings }) =>
        ownPluginPages
          .do({ params: { page, deed }, query: askingFor(about), payload: { row, settings } })
          .pipe(HttpApiClientError.wrap),
  ),
);

const isHost = Schema.is(HostName);

/** A record leads to its page whoever may open that, as far as its page is found by what the plugin says of it. */
const leading =
  ({ session }: Pick<CustomerVisit, "session">) =>
  (record: NamedRecord): string | null => {
    if (session === null) return null;
    switch (record._tag) {
      case "Service":
        return mayAccess(session, "services") ? CustomerRoute.Service.href({ params: { id: record.id } }) : null;
      case "Domain":
        return mayAccess(session, "domains") && isHost(record.name)
          ? CustomerRoute.Domain.href({ params: { name: record.name } })
          : null;
      case "Invoice":
        return mayAccess(session, "billing") ? CustomerRoute.Invoice.href({ params: { id: record.id } }) : null;
      case "Order":
        return mayAccess(session, "orders") ? CustomerRoute.Order.href({ params: { id: record.id } }) : null;
      case "Quote":
        return mayAccess(session, "quotes") ? CustomerRoute.Quote.href({ params: { id: record.id } }) : null;
      case "Project":
        return mayAccess(session, "projects") ? CustomerRoute.Project.href({ params: { id: record.id } }) : null;
      default:
        return null;
    }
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
  route: CustomerRoute & { readonly search: { readonly plugin?: string | undefined } },
) =>
  Array.map(sectionsOn(site, _tag), (page) =>
    PluginSurface(h, {
      key: page.name,
      props: { page, about: id, at: CustomerRoute.print(route), front: route.search.plugin },
    }),
  );
