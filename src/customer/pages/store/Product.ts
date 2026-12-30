/** A product, with the form that puts it into the cart. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { explain } from "#components/Failure";
import * as Form from "#components/Form";
import { Arriving, LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Path } from "#components/Place";
import { beginningOf, foreign, Prose } from "#components/Prose";
import { Figures, Head } from "#components/Record";
import { Notice, Status } from "#components/Show";
import { Wrong } from "#components/Submission";
import { type Wording, Words } from "#components/Words";
import { mayAccess } from "#domain/Access";
import type { StoreProduct } from "#domain/Store";

import * as About from "../../About.ts";
import { Basket, Change, changing } from "../../Basket.ts";
import { OpenCart } from "../../CartSheet.ts";
import { CustomerRoute, type ProductWish } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { again, Configuration, lackingOf, Subject, usual, wantedOf } from "./Configuration.ts";
import { ConfigurationFields } from "./ConfigurationFields.ts";
import { FreeOrder, isOrderedAtOnce } from "./FreeOrder.ts";
import { OrderStages } from "./OrderPart.ts";
import { openedIn } from "./Priced.ts";
import {
  FollowDomains,
  GetAffiliate,
  ListExtensions,
  LookUpDomain,
  lookOf,
  QuoteCart,
  ShowKept,
  ShowProduct,
  ShowWait,
} from "./Queries.ts";
import { Recommendations } from "./Recommendations.ts";
import type { StoreTexts } from "./Shelf.ts";
import { SoldOut } from "./SoldOut.ts";
import { StraightOn } from "./StraightOn.ts";
import { Trial, Wanted } from "./Trial.ts";

const ConfigurationForm = Form.about("ConfigurationForm", Subject, {
  input: Configuration,
  command: Trial,
  args: (configuration, subject) => ({ wanted: wantedOf(configuration, subject), look: subject.look }),
  isFleeting: true,
});

const Message = UiSchema.TaggedEnum({
  /** What is in the cart by the ID of `item` is had like that from now on. */
  Configured: { wanted: Wanted, leadsTo: Configuration.fields.leadsTo, item: Schema.NullOr(Schema.String) },
  /** Whoever orders says that nobody has recommended it. */
  Unreferred: {},
});

const { Checkout } = Router.navigable(CustomerRoute);

/** What the operator has written about a product. */
const Described = <M>(h: Html.H<M>, words: Wording, { description }: StoreProduct) =>
  description.text === ""
    ? null
    : h.div.class("narrow").attr("lang", foreign(words, description)).children(Prose(h, description.text));

/** What there is to know of a product before one configures it. */
const Told = <M>(h: Html.H<M>, words: Wording, texts: StoreTexts, product: StoreProduct) => {
  const { description, includedDomain, periods, termDays, traits } = product;
  const { format, messages } = words;
  if (
    description.text === "" &&
    includedDomain === null &&
    periods === null &&
    termDays === null &&
    Array.isReadonlyArrayEmpty(traits)
  ) {
    return null;
  }
  return h.div
    .class("stack")
    .children(
      Described(h, words, product),
      Figures(h, [
        ...Array.map(
          traits,
          ({ name, value }) =>
            [
              name.text,
              value === null ? texts.included : h.span.attr("lang", foreign(words, value)).children(value.text),
            ] as const,
        ),
        [texts.year.count, periods === null ? null : format.number(periods)],
        [texts.lasts, termDays === null ? null : format.days(termDays)],
        [
          texts.domain.title,
          includedDomain === null
            ? null
            : h.div(
                messages.invoice.includedWith(product.name.text),
                h.div
                  .class("small faint")
                  .children(
                    Array.join(
                      [
                        format.list(Array.map(includedDomain.extensions, format.host)),
                        ...Array.map(includedDomain.cycles, (cycle) => messages.vocabulary.cycle[cycle]),
                        messages.vocabulary.inclusionTerm[includedDomain.lasts],
                      ],
                      " · ",
                    ),
                  ),
              ),
        ],
      ]),
    );
};

export const Product = Html.component({
  name: "Product",
  props: Schema.Struct({ route: CustomerRoute.subset(["Product"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit, basket: Basket },
  queries: {
    product: {
      query: ShowProduct,
      args: ({ props, reads }) => ({
        params: { slug: props.route.params.product },
        query: lookOf(reads.visit.reading),
      }),
    },
    kept: {
      query: ShowKept,
      args: ({ props }) => {
        const { kept: id } = props.route.search;
        return id === undefined ? undefined : { params: { id } };
      },
    },
    /** What is kept for the account needs no link to it. */
    own: {
      query: ShowWait,
      args: ({ queries: { product }, reads: { visit } }) =>
        Option.getOrUndefined(
          Option.flatMap(AsyncResult.value(product), ({ id }) =>
            visit.session !== null && mayAccess(visit.session, "orders")
              ? Option.some({ params: { id } })
              : Option.none(),
          ),
        ),
    },
    /** Whoever recommends the shop finds their own link here. */
    affiliate: {
      query: GetAffiliate,
      args: ({ reads: { visit } }) =>
        visit.session !== null && visit.session.isAffiliate && mayAccess(visit.session, "affiliate") ? {} : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: {
      Configured: ($, { item, leadsTo, wanted }) =>
        $.send(
          Basket,
          changing(item === null ? Change.Added(wanted) : Change.Reconfigured({ id: item, ...wanted })),
        ).run((leadsTo === "cart" ? OpenCart.make() : Checkout.push()).pipe(Command.asNoop)),
      Unreferred: ($) => $.send(Basket, changing(Change.Referred({ referral: null }))),
    },
    view: (h) => {
      const { basket, texts, visit, words } = h.reads;
      const { route } = h.props;
      const { store } = texts;
      const { contents } = basket;
      const { format } = words;
      const look = lookOf(visit.reading);
      return LoadedPage(h, words, h.queries.product, (product) => {
        const { description, group, id, isSoldOut, name, searchTexts, slug } = product;
        const told = searchTexts.description ?? beginningOf(description.text);
        const section = CustomerRoute.ProductGroup.href({ params: { group: group.slug } });
        const { wait } = store;
        const { search } = route;
        const own = Option.getOrNull(AsyncResult.value(h.queries.own));
        const linked = Option.getOrNull(AsyncResult.value(h.queries.kept));
        const kept = own?._tag === "Kept" ? own : linked?.productId === id ? linked : null;
        // Until it is known what is kept, there is nothing to configure.
        const isAwaited =
          (search.kept !== undefined && AsyncResult.isInitial(h.queries.kept)) ||
          (search.item !== undefined && !basket.isRead);
        const isOver = search.kept !== undefined && kept === null && !isAwaited;
        const canOrder = (!isSoldOut || kept !== null) && !isAwaited;
        const chosen = Option.getOrNull(
          Array.findFirst(contents.items, (item) => item.id === search.item && item.product.productId === id),
        );
        const waitId = kept?.id ?? chosen?.product.waitId ?? null;
        const isAtOnce = chosen === null && isOrderedAtOnce(visit, product);
        const alone = Array.findFirst(
          contents.domains,
          (domain) => !Array.some(contents.items, (item) => item.product.domain === domain.name),
        );
        const inCart = Option.getOrNull(Option.map(alone, (domain) => format.host(domain.name)));
        const initial =
          chosen === null ? usual(product, search, kept, inCart) : again(product, chosen.product, contents.domains);
        const subject = { productId: id, waitId, shelf: { group: group.slug, product: slug }, name, look };
        const lacking = kept === null && chosen === null ? lackingOf(search, initial) : [];
        /** What the link has chosen, if nothing is left to be said for the order. */
        const straight =
          search.to === "checkout" && chosen === null && Array.isReadonlyArrayEmpty(lacking)
            ? Option.map(Schema.decodeOption(Configuration)(initial), (configuration) =>
                wantedOf(configuration, subject),
              )
            : Option.none();
        const affiliate = Option.getOrNull(AsyncResult.value(h.queries.affiliate));
        const linkTo = (wish: ProductWish) => {
          const { promotion } = contents;
          const page = CustomerRoute.Product.href({
            params: route.params,
            search: { ...wish, ...(promotion === null ? {} : { promotion }) },
          });
          return affiliate === null
            ? { text: new URL(page, visit.site.url).href, label: words.messages.common.copyLink }
            : {
                text: new URL(
                  CustomerRoute.Referral.href({ params: { code: affiliate.code }, search: { to: page } }),
                  visit.site.url,
                ).href,
                label: store.copyReferral,
              };
        };
        const form = () =>
          ConfigurationForm(h, {
            key: chosen?.id ?? waitId ?? id,
            props: { success: null, subject, initial },
            onEmit: {
              Sent: ({ result, values }) =>
                Message.Configured({ wanted: result, leadsTo: values.leadsTo, item: chosen?.id ?? null }),
            },
            view: (parts) =>
              ConfigurationFields(
                h,
                {
                  words,
                  texts: store,
                  look,
                  product,
                  waitId,
                  isInCart: chosen !== null,
                  domains: contents.domains,
                  promotion: contents.promotion,
                  link: linkTo,
                  referral:
                    contents.referral === null ? null : { code: contents.referral.code, removed: Message.Unreferred() },
                  year: {
                    isOpen: search.price === "year",
                    href: CustomerRoute.Product.href({
                      params: route.params,
                      search: { ...search, price: "year" },
                    }),
                  },
                },
                parts,
              ),
          });
        return Page(h, {
          props: {
            title: name.text,
            headTitle: searchTexts.title ?? name.text,
            ...(told === "" ? {} : { description: told }),
            about: About.product(visit.site, product),
          },
          view: (page) =>
            h.section.class("stack stack-l").children(
              h.div.class("stack").children(
                Path(h, words, [
                  { label: texts.titles.Store, href: CustomerRoute.Store.href() },
                  { label: group.name.text, href: section, lang: foreign(words, group.name) },
                ]),
                Head(h, {
                  title: page.title(h.h1.attr("lang", foreign(words, name))),
                  state: canOrder || isAwaited ? null : Status(h, "warn", store.soldOut),
                }),
                canOrder && !isAtOnce && OrderStages(h, store, "configure"),
              ),
              kept !== null && Notice(h, "good", wait.kept(format.instant(kept.until))).attr("role", "status"),
              isOver && Notice(h, "info", wait.over).attr("role", "status"),
              canOrder &&
                Array.isReadonlyArrayNonEmpty(lacking) &&
                Notice(
                  h,
                  "info",
                  store.linkedNoMore(
                    format.list(
                      Array.map(
                        lacking,
                        (part) =>
                          ({
                            domain: store.domain.title,
                            specifications: store.specifications,
                            cycle: store.billed,
                            addons: store.addons,
                          })[part],
                      ),
                    ),
                  ),
                ).attr("role", "status"),
              canOrder ? Told(h, words, store, product) : Described(h, words, product),
              isAwaited ? Arriving(h, words) : !canOrder && SoldOut(h, words, store, product),
              canOrder &&
                isAtOnce &&
                FreeOrder(h, {
                  key: waitId ?? id,
                  props: {
                    product,
                    waitId,
                    configuration: initial,
                    here: CustomerRoute.Product.href({ params: route.params, search }),
                    place: openedIn(visit),
                  },
                }),
              canOrder &&
                !isAtOnce &&
                Option.match(straight, {
                  onNone: form,
                  onSome: (wanted) =>
                    StraightOn(h, {
                      key: "straight",
                      props: { wanted, look },
                      view: (failure) =>
                        failure === null
                          ? h.div.children(Arriving(h, words))
                          : h.div.class("stack stack-l").children(Wrong(h, explain(failure, words)), form()),
                    }),
                }),
              Recommendations(h, { props: { products: [id] } }),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      ShowProduct.layer,
      ShowKept.layer,
      ShowWait.layer,
      FollowDomains.layer,
      GetAffiliate.layer,
      ListExtensions.layer,
      LookUpDomain.layer,
      QuoteCart.layer,
      Trial.layer,
      OpenCart.layer,
    ]),
  );
