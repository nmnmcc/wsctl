/** What whoever writes the software builds into it: where it asks about its license, and how it checks the answer. */
import { Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Copyable } from "#components/Copyable";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Facts } from "#components/Show";
import { Words } from "#components/Words";
import { ProductId } from "#domain/Ids";
import { licensesAddress } from "#domain/Manual";

import { queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class GetLicensing extends UiHttpApi.QueryService<GetLicensing>()("staff/GetLicensing", {
  ...queries,
  group: "catalog",
  endpoint: "licensing",
}) {}

export const LicensingPart = Html.component({
  name: "LicensingPart",
  props: Schema.Struct({ productId: ProductId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { licensing: { query: GetLicensing, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const own = texts.catalog.products;
      return Part(
        h,
        { title: own.licensing },
        Loaded(h, words, h.queries.licensing, (licensing) =>
          licensing === null
            ? h.p.class("faint").children(own.licensingLater)
            : Facts(h, [
                [own.licensingUrl, Copyable(h, { key: "url", props: { text: licensing.url } })],
                [own.licensingKey, Copyable(h, { key: "key", props: { text: licensing.publicKey } })],
                [own.licensingProduct, Copyable(h, { key: "product", props: { text: h.props.productId } })],
              ]),
        ),
        h.a.attrs({ href: licensesAddress, rel: "external" }).children(own.licensingGuide),
      );
    },
  })
  .pipe(Component.provide([GetLicensing.layer]));
