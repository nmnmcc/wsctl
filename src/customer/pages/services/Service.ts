/** The pages about one service: a website, a server, or anything else that a customer has. */
import { Array, Effect, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LoadedPage } from "#components/Loaded";
import { Missing } from "#components/Missing";
import { Path } from "#components/Place";
import { Words } from "#components/Words";
import { OwnServiceView } from "#domain/Services";

import * as Navigation from "../../Navigation.ts";
import { PluginSections } from "../../PluginPages.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Denied } from "../account/Denied.ts";
import { hrefOf, movedTo, ServiceRoute } from "./Address.ts";
import { Backups } from "./Backups.ts";
import { Cancel } from "./Cancel.ts";
import { Certificate } from "./Certificate.ts";
import { titleOf } from "./Frame.ts";
import { MachineConsole } from "./MachineConsole.ts";
import { Mailboxes } from "./Mailboxes.ts";
import { Panel } from "./Panel.ts";
import { Plan } from "./Plan.ts";
import { GetService, GetSite, KeepSite } from "./Queries.ts";
import { lackedFor, partsOf, rightsOf } from "./Rights.ts";
import { Setup } from "./Setup.ts";
import { Summary } from "./Summary.ts";
import { Tools } from "./Tools.ts";
import { UsagePage } from "./Usage.ts";

/** The page about it that was asked for. */
const Asked = Html.component({
  name: "AskedPart",
  props: Schema.Struct({ route: ServiceRoute, service: OwnServiceView }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts, visit: Visit, words: Words },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { route, service } = h.props;
    const { texts, visit, words } = h.reads;
    const props = { service };
    if (route._tag === "Service" || route._tag === "Site") {
      return h.div
        .class("stack stack-l")
        .children(
          service.status === "pending" ? Setup(h, { props }) : Summary(h, { props: { service, deeds: route.search } }),
          ...PluginSections(h, visit, { _tag: "Service", id: service.id }, route),
        );
    }
    const { params, search } = route;
    const needed = lackedFor(visit, service, params.part);
    if (needed !== null)
      return Denied(h, {
        props: {
          title: params.part === "cancel" ? texts.services.cancel.title : texts.services.parts[params.part],
          needed,
        },
      });
    // Whoever comes to a page that says nothing about this service learns that there is none.
    if (!Array.contains(partsOf(rightsOf(visit, service), service), params.part)) return Missing(h, {});
    const page = {
      certificate: () => Certificate(h, { props: { service, form: search.form ?? null } }),
      mail: () => Mailboxes(h, { props: { service, search } }),
      tools: () => Tools(h, { props: { service, search } }),
      backups: () => Backups(h, { props: { service, chosen: search.backup ?? null } }),
      usage: () => UsagePage(h, { props: { service, isLimiting: search.form === "limit" } }),
      access: () => Panel(h, { props: { service, search } }),
      console: () => MachineConsole(h, { props }),
      plan: () => Plan(h, { props }),
      cancel: () => Cancel(h, { props }),
    }[params.part]();
    // The address of a website has its name, and that of anything else only what it is known by here.
    return route._tag === "SitePart" || visit.session === null
      ? page
      : h.div
          .class("stack stack-l")
          .children(
            Path(h, words, [
              ...Navigation.above(
                words,
                texts,
                Navigation.placesFor(words, texts, visit.session, visit.site, route),
                route,
              ),
              { label: titleOf(words, service), href: hrefOf(service) },
            ]),
            page,
          );
  },
});

const Message = UiSchema.TaggedEnum({
  Found: { service: OwnServiceView },
  /** The page at the address of its domain has it from the beginning. */
  Kept: { service: OwnServiceView },
});

export const Service = Html.component({
  name: "Service",
  props: Schema.Struct({ route: ServiceRoute }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words },
  queries: {
    service: {
      query: GetService,
      args: ({ props: { route } }) =>
        route._tag === "Service" || route._tag === "ServicePart" ? { params: { id: route.params.id } } : undefined,
    },
    site: {
      query: GetSite,
      args: ({ props: { route } }) =>
        route._tag === "Site" || route._tag === "SitePart" ? { params: { domain: route.params.domain } } : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: {
      Found: ($, { service }) =>
        $.run(KeepSite.make({ service }).pipe(Command.map((kept) => Message.Kept({ service: kept })))),
      Kept: ($, { service }) => {
        const address = movedTo($.props.route, service);
        return address === null ? $.model : $.run(address.pipe(Command.asNoop));
      },
    },
    subscriptions: ({ props: { route }, queries: { service } }) =>
      Option.match(
        Option.filter(AsyncResult.value(service), (found) => movedTo(route, found) !== null),
        {
          onNone: () => [],
          onSome: (found) => [
            Subscription.make("moved", [found.id], () =>
              Stream.fromEffect(Effect.succeed(Message.Found({ service: found }))),
            ),
          ],
        },
      ),
    view: (h) => {
      const { route } = h.props;
      const found = route._tag === "Service" || route._tag === "ServicePart" ? h.queries.service : h.queries.site;
      return LoadedPage(h, h.reads.words, found, (service) => Asked(h, { props: { route, service } }));
    },
  })
  .pipe(Component.provide([GetService.layer, GetSite.layer, KeepSite.layer]));
