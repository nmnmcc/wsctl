/** Products and domains that are sold together, with the form that puts them into the cart. */
import { Array, Schema } from "effect";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Form from "#components/Form";
import { Arriving, LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Path } from "#components/Place";
import { beginningOf, foreign, Prose } from "#components/Prose";
import { Figures, Head } from "#components/Record";
import { Status } from "#components/Show";
import { Words } from "#components/Words";

import { Basket, Change, changing } from "../../Basket.ts";
import { OpenCart } from "../../CartSheet.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { beginning, BundleConfiguration, BundleSubject, wantedOf } from "./BundleConfiguration.ts";
import { BundleFields } from "./BundleFields.ts";
import { BundlePrice } from "./BundleList.ts";
import { OrderStages } from "./OrderPart.ts";
import { TaxNote } from "./PriceList.ts";
import { FollowDomains, ListExtensions, LookUpDomain, lookOf, QuoteCart, ShowBundle } from "./Queries.ts";
import { Trial, Wanted } from "./Trial.ts";

const BundleForm = Form.about("BundleForm", BundleSubject, {
  input: BundleConfiguration,
  command: Trial,
  args: (configuration, subject) => ({ wanted: wantedOf(configuration, subject), look: subject.look }),
  isFleeting: true,
});

const Message = UiSchema.TaggedEnum({
  Configured: {
    wanted: Wanted,
    leadsTo: BundleConfiguration.fields.leadsTo,
    bundleId: BundleSubject.fields.bundle.fields.id,
    set: BundleSubject.fields.set,
  },
  /** Whoever orders says that nobody has recommended it. */
  Unreferred: {},
});

const { Checkout } = Router.navigable(CustomerRoute);

export const Bundle = Html.component({
  name: "Bundle",
  props: Schema.Struct({ route: CustomerRoute.subset(["Bundle"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit, basket: Basket },
  queries: {
    bundle: {
      query: ShowBundle,
      args: ({ props, reads }) => ({
        params: { slug: props.route.params.bundle },
        query: lookOf(reads.visit.reading),
      }),
    },
  },
})
  .make({
    init: () => null,
    update: {
      Configured: ($, { bundleId, leadsTo, set, wanted }) =>
        $.send(
          Basket,
          changing(set === null ? Change.Added(wanted) : Change.Rebundled({ bundleId, set, ...wanted })),
        ).run((leadsTo === "cart" ? OpenCart.make() : Checkout.push()).pipe(Command.asNoop)),
      Unreferred: ($) => $.send(Basket, changing(Change.Referred({ referral: null }))),
    },
    view: (h) => {
      const { basket, texts, visit, words } = h.reads;
      const { store } = texts;
      const { contents } = basket;
      const { set: wanted } = h.props.route.search;
      const own = store.bundles;
      return LoadedPage(h, words, h.queries.bundle, (bundle) => {
        const { currency, description, endsOn, group, id, name, offer, recurring, taxes } = bundle;
        const told = beginningOf(description.text);
        const isThere = Array.some(
          [
            ...Array.map(contents.items, ({ product }) => product.bundled),
            ...Array.map(contents.domains, (one) => one.bundled),
          ],
          (part) => part !== undefined && part.bundleId === id && part.set === wanted,
        );
        const subject = {
          bundle,
          set: wanted !== undefined && isThere ? wanted : null,
          look: lookOf(visit.reading),
        };
        // Until it is known what is in the cart, there is nothing to change.
        const isAwaited = wanted !== undefined && !basket.isRead;
        return Page(h, {
          props: { title: name.text, ...(told === "" ? {} : { description: told }) },
          view: (page) =>
            h.section.class("stack stack-l").children(
              h.div.class("stack").children(
                Path(h, words, [
                  { label: texts.titles.Store, href: CustomerRoute.Store.href() },
                  ...(group === null
                    ? []
                    : [
                        {
                          label: group.name.text,
                          href: CustomerRoute.ProductGroup.href({ params: { group: group.slug } }),
                          lang: foreign(words, group.name),
                        },
                      ]),
                ]),
                Head(h, {
                  title: page.title(h.h1.attr("lang", foreign(words, name))),
                  state: offer === null ? Status(h, "warn", words.messages.rule.bundle_not_offered) : null,
                }),
                offer !== null && OrderStages(h, store, "configure"),
              ),
              h.div.class("stack").children(
                description.text !== "" &&
                  h.div.class("narrow").attr("lang", foreign(words, description)).children(Prose(h, description.text)),
                offer !== null &&
                  Figures(h, [
                    [store.domain.price, BundlePrice(h, words, store, currency, offer)],
                    [own.renewals.title, recurring ? own.renewals.reduced : own.renewals.usual],
                    [own.endsOn, endsOn === null ? null : words.format.day(endsOn)],
                  ]),
                offer !== null && TaxNote(h, words, store, taxes),
              ),
              offer !== null &&
                (isAwaited
                  ? Arriving(h, words)
                  : BundleForm(h, {
                      key: subject.set ?? "new",
                      props: { success: null, subject, initial: beginning(subject, contents) },
                      onEmit: {
                        Sent: ({ result, values }) =>
                          Message.Configured({
                            wanted: result,
                            leadsTo: values.leadsTo,
                            bundleId: id,
                            set: subject.set,
                          }),
                      },
                      view: (form) =>
                        BundleFields(
                          h,
                          {
                            words,
                            texts: store,
                            subject,
                            domains: contents.domains,
                            referral:
                              contents.referral === null
                                ? null
                                : { code: contents.referral.code, removed: Message.Unreferred() },
                          },
                          form,
                        ),
                    })),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      ShowBundle.layer,
      FollowDomains.layer,
      ListExtensions.layer,
      LookUpDomain.layer,
      QuoteCart.layer,
      Trial.layer,
      OpenCart.layer,
    ]),
  );
