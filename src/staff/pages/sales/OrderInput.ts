/** What the form for a new order holds, and what is sent of it. */
import { Array, Option, pipe, Record, Result, Schema, Struct } from "effect";

import { choicesOf, Settings } from "#components/Choices";
import { CalendarDate } from "#domain/CalendarDate";
import { isOrderable } from "#domain/Cart";
import { Choices } from "#domain/Choice";
import { ProductId } from "#domain/Ids";
import { noNumber } from "#domain/Problem";
import { withAnswers, withQuestions } from "#domain/Questions";
import { questionsWith } from "#domain/RegistryFields";
import type { Assortment, SellableBundle, SellableProduct } from "#domain/Selling";
import { OwnFees, Sale, SoldCart, SoldDomain, SoldProduct } from "#domain/Selling";
import { extensionOf, HostName } from "#domain/Text";

/** How many of an add-on are sold, and at which price. None of it means that it is not wanted. */
export const Extra = Schema.Struct({
  quantity: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1000 })),
  fees: Schema.NullOr(OwnFees),
});

/** A form has everything filled in that a program may leave out. */
const filled = {
  domain: SoldProduct.fields.domain.to,
  fees: SoldProduct.fields.fees.to,
  quantity: SoldProduct.fields.quantity.to,
};

const Item = Schema.Struct({
  ...Struct.omit(SoldProduct.fields, ["addons", "choices", "parentId"]),
  ...filled,
  /** What a bundle has chosen. It counts as long as nobody has looked at the other options. */
  given: Choices,
  settings: Settings,
  extras: Schema.Record(ProductId, Extra),
});
export type WrittenItem = typeof Item.Encoded;

const Wanted = withQuestions({ ...SoldDomain.fields, fees: SoldDomain.fields.fees.to });

export const OrderInput = Schema.Struct({
  ...Struct.omit(Sale.fields, ["cart"]),
  /** Nothing as long as nobody has chosen another day than the one that follows from the ways to pay. */
  dueOn: Schema.NullOr(CalendarDate),
  registrant: Sale.fields.registrant.to,
  gateway: Sale.fields.gateway.to,
  notes: Sale.fields.notes.to,
  remark: Sale.fields.remark.to,
  affiliateId: Sale.fields.affiliateId.to,
  beginsAtOnce: Schema.Boolean,
  products: Schema.Array(Item),
  domains: Schema.Array(Wanted),
  reduction: SoldCart.fields.reduction.to,
}).check(...isOrderable);
export type OrderInput = typeof OrderInput.Type;
export type Written = typeof OrderInput.Encoded;

/** A product as it is sold at first: in its shortest cycle, with as little as possible. What the catalogue has no price for needs one. */
export const usual = ({ id, offers, payType }: SellableProduct): WrittenItem => ({
  productId: id,
  quantity: 1,
  cycle: pipe(
    Array.head(offers),
    Option.map(Struct.get("cycle")),
    Option.getOrElse(() => (payType === "recurring" ? "monthly" : payType)),
  ),
  domain: null,
  fees: payType !== "free" && Array.isReadonlyArrayEmpty(offers) ? { price: noNumber, setup: 0 } : null,
  given: [],
  settings: {},
  extras: {},
});

export const blankDomain: Written["domains"][number] = {
  name: "",
  kind: "register",
  years: 1,
  authCode: null,
  extras: [],
  nameservers: [],
  language: null,
  fees: null,
  questions: [],
};

type Entries = Pick<Written, "domains" | "products">;
type Mark = NonNullable<WrittenItem["bundled"]>;

const marksIn = ({ domains, products }: Entries): ReadonlyArray<Mark> =>
  Array.flatMap([...products, ...domains], ({ bundled }) => Array.fromNullishOr(bundled));

/** What a bundle has in that place. */
export const partIn = (bundles: ReadonlyArray<SellableBundle>, mark: Mark | undefined) =>
  Option.flatMap(
    Array.findFirst(bundles, ({ id }) => id === mark?.bundleId),
    ({ name, parts }) => Option.map(Array.get(parts, mark?.part ?? 0), (content) => ({ name, content })),
  );

/** Adds all parts of a bundle, each with what the bundle has chosen for it. */
export const withBundle = (
  { domains, products }: Entries,
  { id: bundleId, parts }: SellableBundle,
  offered: ReadonlyArray<SellableProduct>,
): Entries => {
  const marks = marksIn({ domains, products });
  const taken = Array.filter(marks, (mark) => mark.bundleId === bundleId);
  const free = Array.findFirst(Array.range(1, taken.length + 1), (number) =>
    Array.every(taken, ({ set }) => set !== `${number}`),
  );
  const markOf = (part: number): Mark => ({ bundleId, set: `${Option.getOrElse(free, () => 1)}`, part });
  return {
    products: [
      ...products,
      ...Array.flatMap(parts, (content, part) =>
        content._tag === "Domain"
          ? []
          : Array.map(
              Array.filter(offered, ({ id }) => id === content.productId),
              (product): WrittenItem => {
                const item = usual(product);
                return {
                  ...item,
                  quantity: content.quantity,
                  cycle: content.cycle ?? item.cycle,
                  given: content.choices,
                  extras: Record.fromEntries(
                    Array.map(content.addons, ({ productId, quantity }) => [productId, { quantity, fees: null }]),
                  ),
                  bundled: markOf(part),
                };
              },
            ),
      ),
    ],
    domains: [
      ...domains,
      ...Array.flatMap(parts, (content, part) =>
        content._tag === "Product"
          ? []
          : [
              {
                ...blankDomain,
                kind: content.kinds[0] ?? blankDomain.kind,
                years: content.years ?? blankDomain.years,
                extras: content.extras,
                bundled: markOf(part),
              },
            ],
      ),
    ],
  };
};

/** What is left of a bundle once one of its parts was taken out is ordered by itself, and costs what it always does. */
export const withoutRests = (entries: Entries, bundles: ReadonlyArray<SellableBundle>): Entries => {
  const marks = marksIn(entries);
  const isWhole = ({ bundleId, set }: Mark) =>
    Array.some(
      bundles,
      ({ id, parts }) =>
        id === bundleId &&
        Array.countBy(marks, (mark) => mark.bundleId === bundleId && mark.set === set) === parts.length,
    );
  const marked = <A extends { readonly bundled?: Mark }>(entry: A) =>
    entry.bundled === undefined || isWhole(entry.bundled) ? entry : Struct.omit(entry, ["bundled"]);
  return { products: Array.map(entries.products, marked), domains: Array.map(entries.domains, marked) };
};

type Row = Written["domains"][number];
/** The extensions that are sold, each with what its registry asks. */
type Extensions = ReadonlyArray<Pick<Assortment["extensions"][number], "extension" | "fields">>;

/** What the registry of a name asks, if its extension is sold. Nothing, if it is not. */
export const askedFor = (extensions: Extensions, name: string) =>
  pipe(
    Schema.decodeOption(HostName)(name),
    Option.flatMap(extensionOf),
    Option.flatMap((wanted) => Array.findFirst(extensions, ({ extension }) => extension === wanted)),
    Option.map(Struct.get("fields")),
  );

/** A domain by another name. Another registry may ask something else, and nothing that it asks as well has to be filled in again. */
export const renamed = (extensions: Extensions, domain: Row, name: string): Row => ({
  ...domain,
  name,
  questions: questionsWith(
    Option.getOrElse(askedFor(extensions, name), () => []),
    Record.fromEntries(Array.map(domain.questions, ({ key, value }) => [key, value])),
  ),
});

/** What is set up under a domain of the order: what its bundle has beside it, or else the first product of that name. */
const under = (
  products: Entries["products"],
  { bundled, name }: Row,
  offered: ReadonlyArray<SellableProduct>,
): Entries["products"] => {
  const found = Array.filter(
    products,
    (item) =>
      (item.domain ?? "") === name &&
      item.bundled?.bundleId === bundled?.bundleId &&
      item.bundled?.set === bundled?.set &&
      Array.some(offered, ({ id, needsName }) => id === item.productId && needsName),
  );
  return bundled === undefined ? Array.take(found, 1) : found;
};

/** With other domains. What is set up under one of them keeps being so when that gets another name. */
export const withDomains = (
  { domains, products }: Entries,
  next: Written["domains"],
  offered: ReadonlyArray<SellableProduct>,
): Entries => {
  const names = Array.flatMap(next.length === domains.length ? Array.zip(domains, next) : [], ([before, after]) =>
    before.name === after.name ? [] : [{ items: under(products, before, offered), name: after.name }],
  );
  return {
    domains: next,
    products: Array.map(products, (item) =>
      Option.match(
        Array.findFirst(names, ({ items }) => Array.some(items, (one) => one === item)),
        { onNone: () => item, onSome: ({ name }) => ({ ...item, domain: name === "" ? null : name }) },
      ),
    ),
  };
};

/** With other products. A domain that is ordered for one of them gets the name that this gets, unless its bundle has it. */
export const withProducts = (
  { domains, products }: Entries,
  next: Written["products"],
  {
    extensions,
    products: offered,
  }: { readonly extensions: Extensions; readonly products: ReadonlyArray<SellableProduct> },
): Entries => ({
  products: next,
  domains: Array.map(domains, (domain) => {
    const [item] = domain.bundled === undefined ? under(products, domain, offered) : [];
    const after = item === undefined || next.length !== products.length ? undefined : next[products.indexOf(item)];
    return after === undefined || (after.domain ?? "") === domain.name
      ? domain
      : renamed(extensions, domain, after.domain ?? "");
  }),
});

/** How the domain of a product comes along: by being registered or transferred in the same order, or not at all. */
export const registrationOf = ({ domains }: Pick<Entries, "domains">, { domain }: Pick<WrittenItem, "domain">) =>
  Array.findFirst(domains, ({ name }) => name === domain);

/** The same order with that domain coming along in another way. */
export const registering = (
  domains: Written["domains"],
  name: string,
  kind: Row["kind"] | null,
  extensions: Extensions,
): Written["domains"] => {
  if (kind === null) return Array.filter(domains, (domain) => domain.name !== name);
  return Array.some(domains, (domain) => domain.name === name)
    ? Array.map(domains, (domain) => (domain.name === name ? { ...domain, kind } : domain))
    : [...domains, renamed(extensions, { ...blankDomain, kind }, name)];
};

/** The name that the next domain of an order most likely has: that of a product which has one that does not come along yet. */
export const nextDomain = (entries: Entries, extensions: Extensions): Row =>
  pipe(
    Array.findFirst(
      entries.products,
      (item) =>
        item.domain !== null &&
        Option.isSome(askedFor(extensions, item.domain)) &&
        Option.isNone(registrationOf(entries, item)),
    ),
    Option.match({
      onNone: () => blankDomain,
      onSome: ({ domain }) => renamed(extensions, blankDomain, domain ?? ""),
    }),
  );

/** What a discount of its own is for, as long as that is in the order. Otherwise it is for the whole order. */
export const rangeOf = <Id extends string, Domains>(
  {
    domains,
    products,
  }: { readonly domains: ReadonlyArray<unknown>; readonly products: ReadonlyArray<{ readonly productId: string }> },
  range: { readonly domains?: Domains; readonly products?: ReadonlyArray<Id> },
) => ({
  domains: Array.isReadonlyArrayEmpty(domains) ? null : (range.domains ?? null),
  products: Array.filter(range.products ?? [], (id) => Array.some(products, ({ productId }) => productId === id)),
});

const cartOf = ({
  domains,
  products,
  reduction,
}: Pick<OrderInput, "domains" | "products" | "reduction">): SoldCart => ({
  domains: Array.map(domains, withAnswers),
  reduction: reduction?._tag === "Own" ? { ...reduction, ...rangeOf({ domains, products }, reduction) } : reduction,
  products: Array.map(products, ({ extras, given, settings, ...product }) => ({
    ...product,
    parentId: null,
    choices: Record.isEmptyReadonlyRecord(settings) ? given : choicesOf(settings),
    addons: Array.filter(
      Array.map(Record.toEntries(extras), ([productId, extra]) => ({ productId, ...extra })),
      ({ quantity }) => quantity > 0,
    ),
  })),
});

export const saleOf = ({ dueOn, ...input }: OrderInput): Sale => ({
  ...Struct.omit(input, ["domains", "products", "reduction"]),
  ...(dueOn === null ? {} : { dueOn }),
  cart: cartOf(input),
});

const readItem = Schema.decodeOption(Item);
const readDomain = Schema.decodeOption(Wanted);
const readReduction = Schema.decodeOption(OrderInput.fields.reduction);
const isCart = Schema.is(SoldCart);

/** Whether something would be set up under a domain, and nobody has entered which one. It has a price all the same. */
export const lacksDomain =
  (offered: ReadonlyArray<Pick<SellableProduct, "id" | "needsName">>) =>
  ({ domain, productId }: Pick<SoldProduct, "domain" | "productId">): boolean =>
    domain === null && Array.some(offered, ({ id, needsName }) => id === productId && needsName);

/** What of an order is filled in completely, as far as it can have a price, and what is not. */
export const soFar = ({ domains, products, reduction }: Written) => {
  const [items, openItems] = Array.partition(products, (item) => Result.fromOption(readItem(item), () => item));
  const [names, openDomains] = Array.partition(domains, (domain) =>
    Result.fromOption(readDomain(domain), () => domain),
  );
  const taken = readReduction(reduction);
  // A bundle has its price once all of its parts are filled in.
  const openMarks = marksIn({ products: openItems, domains: openDomains });
  const marked = <A extends { readonly bundled?: Mark }>(entry: A) =>
    Array.some(openMarks, ({ bundleId, set }) => entry.bundled?.bundleId === bundleId && entry.bundled.set === set)
      ? Struct.omit(entry, ["bundled"])
      : entry;
  const cart = cartOf({
    products: Array.map(items, marked),
    // Nobody pays for the same domain twice. The form says that it is there twice.
    domains: Array.map(
      Array.dedupeWith(names, (one, other) => one.name === other.name),
      marked,
    ),
    reduction: Option.getOrNull(taken),
  });
  return {
    cart: isCart(cart) ? cart : null,
    openItems,
    openNames: Array.map(openDomains, Struct.get("name")),
    isReductionOpen: Option.isNone(taken),
  };
};
