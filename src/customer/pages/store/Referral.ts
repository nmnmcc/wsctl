/** Where the link of an affiliate leads: it is remembered who brought the visitor, who goes on to the store. */
import { DateTime, Option, pipe, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Page } from "#components/Page";
import { Words } from "#components/Words";
import { NotFound } from "#domain/Errors";

import { Basket, Change, changing } from "../../Basket.ts";
import { aside } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class CountVisit extends UiHttpApi.CommandService<CountVisit>()("customer/CountVisit", {
  ...aside,
  group: "affiliateLinks",
  endpoint: "visit",
}) {}

const Message = UiSchema.TaggedEnum({
  Counted: {},
  /** Nobody has the code. Whoever brought the visitor before still counts. */
  Unknown: {},
});

/** The pages to which the link can lead on. Nothing else in its address leads anywhere. */
const isInStore = Schema.is(CustomerRoute.subset(["Store", "ProductGroup", "Product", "DomainSearch"]));

const onwardTo = (address = "") =>
  pipe(
    CustomerRoute.parse(address),
    Option.filter(isInStore),
    Option.getOrElse(() => CustomerRoute.Store()),
    (page) => Router.replace(CustomerRoute, page).pipe(Command.asNoop),
  );

export const Referral = Html.component({
  name: "Referral",
  props: Schema.Struct({ route: CustomerRoute.subset(["Referral"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit, basket: Basket },
})
  .make({
    init: ($) =>
      $.set(null).run(
        // The visitor does not have to know if the visit could not be counted.
        CountVisit.make({ params: $.props.route.params }).pipe(
          Command.match({
            onSuccess: () => Message.Counted(),
            onFailure: (failure) => (Schema.is(NotFound)(failure) ? Message.Unknown() : Message.Counted()),
          }),
        ),
      ),
    update: ($, message) => {
      const { params, search } = $.props.route;
      const onward = onwardTo(search.to);
      return Message.match(message, {
        Counted: () => {
          const { openedAt, site } = $.reads.visit;
          if (site.affiliates === null) return $.run(onward);
          const referral = { code: params.code, until: DateTime.add(openedAt, { days: site.affiliates.remembersFor }) };
          return $.send(Basket, changing(Change.Referred({ referral }))).run(onward);
        },
        Unknown: () => $.run(onward),
      });
    },
    view: (h) => {
      const { texts, words } = h.reads;
      return Page(h, {
        props: { title: texts.titles.Referral, isPrivate: true },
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
  .pipe(Component.provide(CountVisit.layer));
