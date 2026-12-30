/** A link that counts who follows it: they go on to the page that it leads to, with the code that it brings in the cart. */
import { DateTime, Option, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Leave } from "#components/Leave";
import { Page } from "#components/Page";
import { Words } from "#components/Words";
import { pageAt, type SiteView } from "#domain/Site";
import { FollowedLink } from "#domain/TrackingLinks";

import { Basket, Change, changing } from "../../Basket.ts";
import { aside } from "../../Client.ts";
import { CustomerRoute, pageAt as routeAt } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const store = CustomerRoute.Store();

class FollowLink extends UiHttpApi.CommandService<FollowLink>()("customer/FollowLink", {
  ...aside,
  group: "trackingLinks",
  endpoint: "follow",
}) {}

const Message = UiSchema.TaggedEnum({
  Followed: { link: FollowedLink },
  /** There is no such link, or nobody could be asked. The store is there for everybody. */
  Lost: {},
});

/** A page of the installation is opened in place, and any other one is loaded. */
const onwardTo = (site: Pick<SiteView, "url">, target: string) => {
  const address = pageAt(site, target);
  return Option.match(routeAt(address, new URL(site.url)), {
    onNone: () => Leave.make({ to: address }),
    // A link that leads to itself would never end.
    onSome: (route) => Router.replace(CustomerRoute, route._tag === "TrackingLink" ? store : route),
  }).pipe(Command.asNoop);
};

export const TrackingLink = Html.component({
  name: "TrackingLink",
  props: Schema.Struct({ route: CustomerRoute.subset(["TrackingLink"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit, basket: Basket },
})
  .make({
    init: ($) =>
      $.set(null).run(
        FollowLink.make({ params: $.props.route.params }).pipe(
          Command.match({ onSuccess: (link) => Message.Followed({ link }), onFailure: () => Message.Lost() }),
        ),
      ),
    update: ($, message) => {
      const { openedAt, site } = $.reads.visit;
      return Message.match(message, {
        Followed: ({ link: { days, promotion, target } }) => {
          const { slug } = $.props.route.params;
          const followed = $.send(
            Basket,
            changing(Change.Followed({ link: { slug, until: DateTime.add(openedAt, { days }) } })),
          );
          return (
            promotion === null ? followed : followed.send(Basket, changing(Change.PromotionChosen({ promotion })))
          ).run(onwardTo(site, target));
        },
        Lost: () => $.run(Router.replace(CustomerRoute, store).pipe(Command.asNoop)),
      });
    },
    view: (h) => {
      const { texts, words } = h.reads;
      return Page(h, {
        props: { title: texts.titles.TrackingLink, isPrivate: true },
        view: (page) =>
          h.section
            .class("stack")
            .children(
              page.title(h.h1),
              h.p.class("loading").attr("role", "status").children(words.messages.common.loading),
              h.p(h.a.attr("href", CustomerRoute.Store.href()).children(texts.store.cart.toStore)),
            ),
      });
    },
  })
  .pipe(Component.provide(FollowLink.layer));
