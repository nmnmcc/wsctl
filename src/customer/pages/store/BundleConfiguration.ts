/** How a bundle is ordered: a form for all of its parts, and what becomes of them in the cart. */
import { Array, Option, Schema, Struct } from "effect";

import { type BundledPart, KeptDomain, type KeptCart } from "#domain/Cart";
import { expects } from "#domain/Problem";
import { Look, StoreBundle, type StoreBundlePart } from "#domain/Store";
import type { HostName } from "#domain/Text";
import type { DomainKind } from "#domain/Vocabulary";

import type { Contents } from "../../Basket.ts";
import { again, Configuration, domainsOf, DomainWritten, namesOf, productsOf, usual } from "./Configuration.ts";
import type { Wanted } from "./Trial.ts";

export const BundleConfiguration = Schema.Struct({
  /** What is chosen for each of its products. */
  products: Schema.Array(Configuration),
  /** The same for each of its domains. */
  domains: Schema.Array(DomainWritten).check(
    Schema.makeFilter(
      (domains) => Array.dedupe(Array.map(domains, ({ name }) => name)).length === domains.length,
      expects("unique"),
    ),
  ),
  leadsTo: Configuration.fields.leadsTo,
});
export type BundleConfiguration = typeof BundleConfiguration.Type;
export type BundleWritten = typeof BundleConfiguration.Encoded;

/** What the configuration is about. */
export const BundleSubject = Schema.Struct({
  bundle: StoreBundle,
  /** What its parts share in the cart, if it is there already. */
  set: Schema.NullOr(KeptDomain.fields.bundled.schema.fields.set),
  look: Look,
});
export type BundleSubject = typeof BundleSubject.Type;

type Of<Tag extends StoreBundlePart["_tag"]> = Extract<StoreBundlePart, { readonly _tag: Tag }>;

/** The products of a bundle, each with its place among all parts. */
export const productsIn = ({ parts }: Pick<StoreBundle, "parts">) =>
  Array.flatMap(parts, (part, index): ReadonlyArray<Of<"Product"> & { readonly index: number }> =>
    part._tag === "Product" ? [{ ...part, index }] : [],
  );

/** The same for its domains. */
export const domainsIn = ({ parts }: Pick<StoreBundle, "parts">) =>
  Array.flatMap(parts, (part, index): ReadonlyArray<Of<"Domain"> & { readonly index: number }> =>
    part._tag === "Domain" ? [{ ...part, index }] : [],
  );

/** How a domain of a bundle can be come by. */
export const sourcesOf = ({ kinds }: Of<"Domain">): Array.NonEmptyReadonlyArray<DomainKind> =>
  Array.isReadonlyArrayNonEmpty(kinds) ? kinds : ["register", "transfer"];

/** What is in the cart of a bundle, by the place of each part. */
const inCart = ({ domains, items }: Contents, { bundle: { id }, set }: BundleSubject) => {
  const isAt =
    (index: number) =>
    ({ bundled }: { readonly bundled?: BundledPart }) =>
      bundled !== undefined && bundled.bundleId === id && bundled.set === set && bundled.part === index;
  return {
    productAt: (index: number) => Array.findFirst(items, ({ product }) => isAt(index)(product)),
    domainAt: (index: number) => Array.findFirst(domains, isAt(index)),
  };
};

/** A bundle as it is offered at first, or as it is in the cart already. */
export const beginning = (subject: BundleSubject, contents: Contents): BundleWritten => {
  const { domainAt, productAt } = inCart(contents, subject);
  return {
    products: Array.map(productsIn(subject.bundle), ({ index, product }) =>
      Option.match(productAt(index), {
        onNone: () => usual(product, {}),
        onSome: (item) => again(product, item.product, contents.domains),
      }),
    ),
    domains: Array.map(domainsIn(subject.bundle), (part) => {
      const [source] = sourcesOf(part);
      return Option.match(domainAt(part.index), {
        onNone: () => ({
          source,
          wanted: "",
          name: "",
          years: part.years ?? 1,
          authCode: null,
          extras: [],
          language: null,
        }),
        onSome: ({ extras, kind, name, ...domain }) => ({
          ...Struct.pick(domain, ["authCode", "language", "years"]),
          source: kind,
          wanted: kind === "register" ? name : "",
          name,
          extras: Array.difference(extras, part.extras),
        }),
      });
    }),
    leadsTo: "checkout",
  };
};

/** What of a bundle comes into the cart. */
export const wantedOf = (
  { domains, products }: Pick<BundleConfiguration, "domains" | "products">,
  { bundle, look, set }: BundleSubject,
): Wanted => {
  // The basket has a name of its own for each set that comes in.
  const markOf = (part: number): BundledPart => ({ bundleId: bundle.id, set: set ?? "1", part });
  const first: HostName | null = domains[0]?.name ?? null;
  const wanted = Array.zipWith(productsIn(bundle), products, (part, chosen) => {
    const { given, index, product, takesDomain } = part;
    const names = takesDomain ? [first] : namesOf(chosen);
    return {
      items: Array.map(
        productsOf(chosen, { productId: product.id, waitId: null }, Array.take(names, 1)),
        ({ addons, choices, ...entry }) => ({
          product: {
            ...entry,
            quantity: given.quantity,
            choices: [...given.choices, ...choices],
            addons: [...given.addons, ...addons],
            bundled: markOf(index),
          },
          shelf: { group: product.group.slug, product: product.slug },
          name: product.name,
        }),
      ),
      // One that a product is for beside those of the bundle.
      domains: domainsOf(chosen.domain, look),
    };
  });
  return {
    items: Array.flatMap(wanted, Struct.get("items")),
    domains: [
      ...Array.flatten(
        Array.zipWith(domainsIn(bundle), domains, ({ extras, index }, chosen) =>
          Array.map(domainsOf({ ...chosen, extras: Array.union(extras, chosen.extras) }, look), (domain) => ({
            ...domain,
            bundled: markOf(index),
          })),
        ),
      ),
      ...Array.flatMap(wanted, Struct.get("domains")),
    ],
  };
};

const { domains: Domains, products: Products } = BundleConfiguration.fields;
const Decidable = Schema.Struct({ products: Products, domains: Domains });

const isNamed = (domain: BundleWritten["products"][number]["domain"]): boolean =>
  Option.isSome(Schema.decodeUnknownOption(DomainWritten)(domain));

/** What of a bundle has a price already while it is written. That is nothing before each of its domains has a name. */
export const pricedOf = (written: BundleWritten, subject: BundleSubject): KeptCart | null =>
  Option.getOrNull(
    Option.map(
      Schema.decodeOption(Decidable)({
        domains: written.domains,
        // What a server is called and how one gets into it costs nothing, and neither does a domain without a name.
        products: Array.map(written.products, (product) => ({
          ...product,
          domain: isNamed(product.domain) ? product.domain : null,
          hosts: null,
          sshKey: null,
        })),
      }),
      (configuration) => {
        const { domains, items } = wantedOf(configuration, subject);
        return {
          products: Array.map(items, Struct.get("product")),
          domains,
          renewals: [],
          renewedServices: [],
          renewedNames: [],
          promotion: null,
        };
      },
    ),
  );
