/** The keys with which programs act in an account. Whoever decides who gets in there sees those of everybody. */
import { Array, Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Heading } from "#components/Editing";
import { KeyList, keyRights, Manuals } from "#components/Keys";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Words } from "#components/Words";

import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { keyPlaces, ListOwnKeys } from "./Keys.ts";

export const OwnKeys = Html.component({
  name: "OwnKeys",
  props: Schema.Struct({ route: CustomerRoute.subset(["OwnKeys"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { keys: { query: ListOwnKeys, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { titles } = texts;
      const { keys: own } = words.messages;
      const { site } = visit;
      return Page(h, {
        props: { title: titles.OwnKeys },
        view: (page) =>
          h.section.class("stack").children(
            site.customerKeys
              ? Heading(h, page.title(h.h1), { label: own.add, href: CustomerRoute.NewKey.href() })
              : page.title(h.h1),
            Manuals(h, words, keyPlaces(site)),
            Loaded(h, words, h.queries.keys, (keys) =>
              KeyList(h, words, keys, {
                label: titles.OwnKeys,
                owner: Array.every(keys, ({ maker }) => maker.id === visit.person?.id)
                  ? null
                  : { label: own.maker, of: ({ maker }) => maker.name },
                permissions: keyRights(h, words),
                filter: h.props.route.search.state,
                hrefOf: (id) => CustomerRoute.OwnKey.href({ params: { id } }),
                listed: (state) => CustomerRoute.OwnKeys.href({ search: state === undefined ? {} : { state } }),
              }),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide(ListOwnKeys.layer));
