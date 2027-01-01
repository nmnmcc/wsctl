/** What GoGetSSL sells, and which of it is a certificate for a website. */
import type { CertificateSupplier } from "@nmnmcc/wsctl/plugin";
import { Array, Option, Schema } from "effect";

/** A number that may be written as text. */
export const Whole = Schema.Union([Schema.Int, Schema.FiniteFromString.check(Schema.isInt())]);

const YesNo = Schema.Literals(["yes", "no"]);

/** A product as the list of all has it, which knows what it can hold. */
const Product = Schema.Struct({
  id: Whole,
  name: Schema.String,
  periods: Schema.NonEmptyArray(Whole),
  /** Whether the name in the subject can be a wildcard. */
  wildcard: YesNo,
  is_multidomain: YesNo,
  /** How many names come with it beside the first, and how many of these are wildcards. */
  multidomains_included: Whole,
  wildcard_san_included: Whole,
  /** How many names it can have beside the first. */
  multidomains_maximum: Whole,
  dcv_email: Schema.Boolean,
  dcv_dns: Schema.Boolean,
  dcv_http: Schema.Boolean,
});
type Product = typeof Product.Type;

/** What is looked into for each kind of certificate that is for a website. */
const validations = {
  domain_validation: "domain",
  business_validation: "organization",
  extended_validation: "extended",
} as const satisfies Readonly<Record<string, CertificateSupplier.CertificateOffer["validation"]>>;

/** The same product in the list of those for websites, which alone tells what is looked into. */
const Kind = Schema.Struct({
  id: Whole,
  product_type: Schema.Literals(["domain_validation", "business_validation", "extended_validation"]),
});

export const List = Schema.Struct({ products: Schema.Array(Schema.Unknown) });

/** No certificate of an authority has more names. */
const mostNames = 250;

/** What is sold of a product. Nothing if no name can be proven for it, as for one that signs programs or mails. */
const offerOf = (
  product: Product,
  { product_type }: typeof Kind.Type,
): ReadonlyArray<CertificateSupplier.CertificateOffer> => {
  const proofs = Array.getSomes([
    product.dcv_dns ? Option.some("dns" as const) : Option.none(),
    product.dcv_http ? Option.some("file" as const) : Option.none(),
    product.dcv_email ? Option.some("mail" as const) : Option.none(),
  ]);
  if (!Array.isReadonlyArrayNonEmpty(proofs)) return [];
  // One for a single name can have a number here as well.
  const most = product.is_multidomain === "yes" ? Math.min(1 + product.multidomains_maximum, mostNames) : 1;
  return [
    {
      code: `${product.id}`,
      name: product.name,
      validation: validations[product_type],
      months: product.periods,
      names: { included: Math.min(1 + product.multidomains_included, most), most },
      // Where wildcards are only sold beside the other names, each costs the operator far more than those.
      wildcards: product.wildcard === "yes" ? "only" : product.wildcard_san_included > 0 ? "any" : "none",
      proofs,
    },
  ];
};

/** Those of several things that are as documented. What another one is, nobody can sell. */
const sound =
  <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  (found: ReadonlyArray<unknown>): ReadonlyArray<S["Type"]> =>
    Array.getSomes(Array.map(found, (one) => Schema.decodeUnknownOption(schema)(one)));

/** What can be sold for websites, from both lists. */
export const offersOf = (all: typeof List.Type, forWebsites: typeof List.Type) => {
  const kinds = sound(Kind)(forWebsites.products);
  return Array.flatMap(sound(Product)(all.products), (product) =>
    Option.match(
      Array.findFirst(kinds, ({ id }) => id === product.id),
      { onNone: () => [], onSome: (kind) => offerOf(product, kind) },
    ),
  );
};
