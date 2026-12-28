/**
 * What the store has that is called like what somebody looks for: products, and the domain if they have written one. If it
 * has nothing and nothing else was found either, it says so.
 */
import { Array, Option, pipe, Schema, String } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Lines } from "#components/Lines";
import { Part } from "#components/Record";
import { Empty } from "#components/Show";
import { Words } from "#components/Words";
import { extensionOf, HostName } from "#domain/Text";

import * as Navigation from "../../Navigation.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { isNamed, listedIn } from "../store/PriceList.ts";
import { listLookOf, ShowFront } from "../store/Queries.ts";

const readHost = Schema.decodeUnknownOption(HostName);

export const InStore = Html.component({
  name: "InStore",
  props: Schema.Struct({ search: Schema.String, isLastHope: Schema.Boolean }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { front: { query: ShowFront, args: ({ reads }) => ({ query: listLookOf(reads.visit.reading) }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { isLastHope, search } = h.props;
      const products = Option.match(AsyncResult.value(h.queries.front), {
        onNone: () => [],
        onSome: ({ groups }) => Array.filter(listedIn(groups), (one) => isNamed(one, search)),
      });
      const host = pipe(
        readHost(String.trim(search)),
        Option.filter((name) => visit.site.domains && Option.isSome(extensionOf(name))),
      );
      const lines = [
        ...Array.map(products, ({ group, name, slug }) => ({
          key: slug,
          name: name.text,
          about: group.name.text,
          href: CustomerRoute.Product.href({ params: { group: group.slug, product: slug } }),
        })),
        ...Array.map(Option.toArray(host), (name) => ({
          key: name,
          name: words.format.host(name),
          about: texts.store.domain.title,
          href: CustomerRoute.DomainSearch.href({ search: { name } }),
        })),
      ];
      return h.div
        .attr("aria-live", "polite")
        .children(
          Array.isReadonlyArrayNonEmpty(lines)
            ? Part(h, { title: Navigation.nameOf(texts, visit.session, "Store") }, Lines(h, null, lines))
            : isLastHope &&
                !AsyncResult.isInitial(h.queries.front) &&
                Empty(h, { text: words.messages.common.notFound }),
        );
    },
  })
  .pipe(Component.provide(ShowFront.layer));
