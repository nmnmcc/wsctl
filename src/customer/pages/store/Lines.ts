/** An order line by line: what each costs, or why it cannot be ordered, and how the basket is without it. */
import { Array, Equal, Option, pipe, Schema, Struct } from "effect";
import type { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { foreign } from "#components/Prose";
import type { Wording } from "#components/Words";
import { type BundledPart, type BundleSet, isOfSet, type KeptDomain } from "#domain/Cart";
import type { ProductId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { Currency } from "#domain/Money";
import type { Item } from "#domain/OwnCart";
import type { CartQuote } from "#domain/Store";
import type { DomainExtra } from "#domain/Vocabulary";
import { refusalText } from "#localization/Refusals";

import { Change, type Contents } from "../../Basket.ts";
import { CustomerRoute } from "../../routes.ts";
import { domainIn, type Priced, productIn, type QuotedDomain, type QuotedProduct } from "./Priced.ts";
import type { StoreTexts } from "./Shelf.ts";

/** What takes something out of the basket, and what puts it back as it was. */
export const Removal = Schema.Struct({
  name: Schema.String,
  /** What it says once it is out, with what that costs. */
  told: Schema.String,
  out: Change,
  back: Change,
});
export type Removal = typeof Removal.Type;

/** What is taken out, by the name that tells which it is. */
export interface Removable {
  readonly name: string;
}

export interface Line<R extends Removable = Removal> {
  readonly key: string;
  readonly name: string;
  /** The language of its name, if that is not the one of the page. */
  readonly lang: Language | undefined;
  /** The domain that a product is for, which tells it from another of that name. */
  readonly address: string | null;
  /** Whether that is one that its customer has to have already, as nothing in the cart brings it. */
  readonly isOwnAddress?: boolean;
  readonly details: ReadonlyArray<string>;
  /** The bundle that it is a part of. */
  readonly bundle: string | null;
  /** How often it is paid. */
  readonly cycle: string;
  /** Nothing as long as nobody can say what it costs. */
  readonly amount: string | null;
  /** Why it cannot be ordered, if it cannot. */
  readonly refusal: string | null;
  /** Where the part that begins here is chosen in another way, if it can be. */
  readonly edit: string | null;
  /** Nothing for a fee, which goes with what it is for. */
  readonly removal: R | null;
}

/** The first line of each part is about the part itself. A set-up fee follows it. */
const isFirstOf = <A>(lines: ReadonlyArray<A>, index: number, isSame: (one: A) => boolean): boolean =>
  Option.contains(Array.findFirstIndex(lines, isSame), index);

/** The domain that a product is for, if it has one. */
export const addressOf = ({ format }: Wording, { product }: Pick<Item, "product">): string | null =>
  product.domain === null ? null : format.host(product.domain);

/** What there is to know of the bundle in which something is. */
interface InBundle {
  readonly name: string;
  /** Where its parts are chosen in another way, as long as it can be ordered. */
  readonly edit: string | null;
  /** What takes a part out of it, and what puts all of them back. */
  readonly removal: (name: string, out: Change) => Removal;
}

/** What takes out something that is there by itself. */
export const alone =
  ({ cart }: StoreTexts, back: Change) =>
  (name: string, out: Change): Removal => ({ name, told: cart.removed(name), out, back });

const ofItem = (
  words: Wording,
  texts: StoreTexts,
  item: Item,
  currency: Currency | null,
  { isOwnDomain, lines, refusal }: Pick<QuotedProduct, "isOwnDomain" | "lines" | "refusal">,
  bundle: InBundle | null,
): ReadonlyArray<Line> => {
  const { format, messages } = words;
  const { cycle: cycles } = messages.vocabulary;
  const { id, name, product, shelf } = item;
  const address = addressOf(words, item);
  const edit =
    bundle !== null
      ? bundle.edit
      : shelf === null
        ? null
        : CustomerRoute.Product.href({ params: shelf, search: { item: id } });
  const removal = bundle?.removal ?? alone(texts, Change.Put({ items: [item], domains: [] }));
  const own = { bundle: bundle?.name ?? null };
  const without = (addonId: ProductId): Change =>
    Change.Put({
      items: [
        {
          ...item,
          product: { ...product, addons: Array.filter(product.addons, (addon) => addon.productId !== addonId) },
        },
      ],
      domains: [],
    });
  const isIn = (addonId: ProductId | null) =>
    addonId === null || Array.some(product.addons, ({ productId }) => productId === addonId);
  const told = (called: string) => (address === null ? called : messages.invoice.named(called, address));
  return currency === null || Array.isReadonlyArrayEmpty(lines)
    ? [
        {
          key: id,
          name: name.text,
          lang: foreign(words, name),
          address,
          ...own,
          details: address === null ? [] : [address],
          cycle: cycles[product.cycle],
          amount: null,
          refusal: refusal === null ? null : refusalText(refusal, messages),
          edit,
          removal: removal(told(name.text), Change.ItemRemoved({ id })),
        },
      ]
    : pipe(
        // What was taken out just now is gone before anybody has said what the rest costs.
        Array.filter(lines, ({ addonId }) => isIn(addonId)),
        (left) =>
          Array.map(left, ({ addonId, amount, cycle, details, isBundled, name: called }, index) => ({
            // The first is the line that was there before anybody has said what it costs, and stays that.
            key: index === 0 ? id : `${id} ${index}`,
            name: called,
            lang: undefined,
            address: addonId === null ? address : null,
            isOwnAddress: index === 0 && isOwnDomain,
            bundle: isBundled ? own.bundle : null,
            details,
            cycle: cycles[cycle],
            amount: format.money({ amount, currency }),
            refusal: null,
            edit: index === 0 ? edit : null,
            removal:
              !isFirstOf(left, index, (one) => one.addonId === addonId) || (isBundled && addonId !== null)
                ? null
                : addonId === null
                  ? removal(told(called), Change.ItemRemoved({ id }))
                  : alone(texts, Change.Put({ items: [item], domains: [] }))(told(called), without(addonId)),
          })),
      );
};

const ofDomain = (
  words: Wording,
  texts: StoreTexts,
  domain: KeptDomain,
  currency: Currency | null,
  { lines, refusal }: Pick<QuotedDomain, "lines" | "refusal">,
  bundle: InBundle | null,
): ReadonlyArray<Line> => {
  const { format, messages } = words;
  const { cart } = texts;
  const { extras, kind, name, years } = domain;
  const host = format.host(name);
  const cycle = cart.years(format.count(years));
  const alike = alone(texts, Change.Put({ items: [], domains: [domain] }));
  const removal = bundle?.removal ?? alike;
  const own = { bundle: bundle?.name ?? null };
  const out = Change.DomainRemoved({ name });
  const edit = CustomerRoute.Checkout.href({ search: { domain: name } });
  const without = (extra: DomainExtra): Change =>
    Change.Put({ items: [], domains: [{ ...domain, extras: Array.filter(extras, (one) => one !== extra) }] });
  return currency === null || Array.isReadonlyArrayEmpty(lines)
    ? [
        {
          key: name,
          name: host,
          lang: undefined,
          address: null,
          ...own,
          details: [messages.vocabulary.domainKind[kind]],
          cycle,
          amount: null,
          refusal: refusal === null ? null : refusalText(refusal, messages),
          edit: null,
          removal: removal(host, out),
        },
      ]
    : pipe(
        Array.filter(lines, ({ extra }) => extra === null || Array.contains(extras, extra)),
        Array.map(({ amount, details, extra, isBundled, name: called }) => ({
          key: extra === null ? name : `${name} ${extra}`,
          name: called,
          lang: undefined,
          address: null,
          bundle: isBundled ? own.bundle : null,
          details,
          cycle,
          amount: format.money({ amount, currency }),
          refusal: null,
          edit: extra === null ? edit : null,
          removal: extra === null ? removal(called, out) : isBundled ? null : alike(called, without(extra)),
        })),
      );
};

const unpriced = { isOwnDomain: false, lines: [], refusal: null } as const;

/** Everything that belongs to a bundle, to be put back. */
const allOf = ({ domains, items }: Pick<Contents, "domains" | "items">, set: BundleSet): Change =>
  Change.Put({
    items: Array.filter(items, ({ product }) => isOfSet(set)(product)),
    domains: Array.filter(domains, isOfSet(set)),
  });

/** A bundle as each of its parts has to know it. Whoever takes one out has the others at the price of each by itself. */
const ofBundle = (
  { format }: Wording,
  texts: StoreTexts,
  contents: Pick<Contents, "domains" | "items">,
  { bundleId, set }: BundleSet,
  priced: Priced | null,
): InBundle | null =>
  pipe(
    Option.fromNullOr(priced),
    Option.flatMap(({ quote: { bundles, currency } }) =>
      Option.map(
        Array.findFirst(bundles, (one) => one.bundleId === bundleId && one.set === set && one.name !== ""),
        ({ name, off, refusal, slug }) => {
          const back = allOf(contents, { bundleId, set });
          return {
            name,
            edit:
              slug === null || refusal !== null
                ? null
                : CustomerRoute.Bundle.href({ params: { bundle: slug }, search: { set } }),
            removal: (part: string, out: Change): Removal => ({
              name: part,
              told:
                off === 0
                  ? texts.cart.removed(part)
                  : texts.cart.unbundled(part, name, format.money({ amount: off, currency })),
              out,
              back,
            }),
          };
        },
      ),
    ),
    Option.getOrNull,
  );

/** A bundle that cannot be ordered, with the reason. Without it, its parts cost what each does by itself. */
const refusedBundle = (
  { messages }: Wording,
  texts: StoreTexts,
  contents: Pick<Contents, "domains" | "items">,
  { bundleId, name, refusal, set }: CartQuote["bundles"][number],
): ReadonlyArray<Line> => {
  // One that is not there any more has no name.
  const called = name === "" ? texts.bundles.one : name;
  return refusal === null || Equal.equals(allOf(contents, { bundleId, set }), Change.Put({ items: [], domains: [] }))
    ? []
    : [
        {
          key: `${bundleId} ${set}`,
          name: called,
          lang: undefined,
          address: null,
          bundle: null,
          details: [],
          cycle: "",
          amount: null,
          refusal: refusalText(refusal, messages),
          edit: null,
          removal: alone(texts, allOf(contents, { bundleId, set }))(called, Change.Unbundled({ bundleId, set })),
        },
      ];
};

/** Everything in the basket. What was put in just now has no price yet. */
export const linesIn = (
  words: Wording,
  texts: StoreTexts,
  { domains, items }: Contents,
  priced: Priced | null,
): ReadonlyArray<Line> => {
  const currency = priced?.quote.currency ?? null;
  const known = Option.fromNullOr(priced);
  const bundleOf = ({ bundled }: { readonly bundled?: BundledPart }): InBundle | null =>
    bundled === undefined ? null : ofBundle(words, texts, { domains, items }, bundled, priced);
  return [
    ...Array.flatMap(priced?.quote.bundles ?? [], (bundle) => refusedBundle(words, texts, { domains, items }, bundle)),
    ...Array.flatMap(items, (item) =>
      ofItem(
        words,
        texts,
        item,
        currency,
        Option.getOrElse(
          Option.flatMap(known, (all) => productIn(all, item.id)),
          () => unpriced,
        ),
        bundleOf(item.product),
      ),
    ),
    ...Array.flatMap(domains, (domain) =>
      ofDomain(
        words,
        texts,
        domain,
        currency,
        Option.getOrElse(
          Option.flatMap(known, (all) => domainIn(all, domain.name)),
          () => unpriced,
        ),
        bundleOf(domain),
      ),
    ),
  ];
};

/** What is priced and in no basket yet. */
export const linesOf = (
  { format, messages }: Wording,
  { currency, domains, products }: CartQuote,
): ReadonlyArray<Line> =>
  Array.map(
    [
      ...Array.flatMap(products, Struct.get("lines")),
      ...Array.flatMap(domains, ({ lines }) => Array.map(lines, (line) => ({ ...line, cycle: null }))),
    ],
    ({ amount, cycle, details, name }, index) => ({
      key: `${index}`,
      name,
      lang: undefined,
      address: null,
      bundle: null,
      details,
      cycle: cycle === null ? "" : messages.vocabulary.cycle[cycle],
      amount: format.money({ amount, currency }),
      refusal: null,
      edit: null,
      removal: null,
    }),
  );

/** One line in a sum, with what takes it out where a page can do that. */
export const LineEntry = <M, R extends Removable>(
  h: Html.H<M>,
  words: Wording,
  texts: StoreTexts,
  { amount, bundle, details, edit, isOwnAddress = false, key, lang, name, refusal, removal }: Line<R>,
  onRemove: ((removal: R) => M) | null,
) =>
  h.li.key(key).children(
    h.div.class("written").children(
      (refusal === null ? h.span : h.del).attr("lang", lang).children(name),
      ...Array.map(refusal === null ? [...details, ...Array.fromNullishOr(bundle)] : [refusal], (detail, index) =>
        h.div.key(`${index}`).class("faint small").children(detail),
      ),
      // It may have lost the domain that was ordered with it just now, and leads to another one.
      isOwnAddress &&
        h.div
          .key("own")
          .class("small")
          .children(
            texts.domain.sources.own,
            " ",
            edit !== null &&
              h.a.attrs({ href: edit, "aria-label": texts.cart.edit(name) }).children(words.messages.common.edit),
          ),
    ),
    h.div
      .class("line-end")
      .children(
        h.span.class("number").children(amount ?? "–"),
        onRemove !== null &&
          removal !== null &&
          Button(h, { label: words.messages.common.takeOut, look: "text", onPress: onRemove(removal) }).attr(
            "aria-label",
            texts.cart.remove(removal.name),
          ),
      ),
  );
