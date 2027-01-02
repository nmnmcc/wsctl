/** What an order says besides what is in the cart, as the form of the checkout holds it, and the order that comes of it. */
import { Array, Option, Record, Result, Schema, String, Struct } from "effect";

import { at, type Cell, inNotation, orNone, ticked } from "#components/Form";
import type { Kept } from "#components/Unsent";
import type { Wording } from "#components/Words";
import { Amount } from "#domain/Amount";
import { KeptCart } from "#domain/Cart";
import { answersOf, type AskedField, questionOf } from "#domain/CustomFields";
import type { FrameView } from "#domain/Front";
import { PayMethodId } from "#domain/Ids";
import { GatewayName } from "#domain/Modules";
import { type FirstOrder, Placement } from "#domain/Orders";
import { Keepable, type PayMethodView, ProviderFields, type WayToOrder, type WayToPay } from "#domain/Payments";
import { Questions } from "#domain/Questions";
import type { CartQuote } from "#domain/Store";
import { OptionalCode } from "#domain/Text";
import { gatewayNotice, moduleName, ownWayName } from "#localization/Cells";

import { Agreed } from "../../Agreement.ts";
import { methodName } from "../billing/Charged.ts";
import { arrivalOf } from "../billing/Ways.ts";
import type { Priced } from "./Priced.ts";

export const OrderInput = Schema.Struct({
  ...Struct.pick(Placement.fields, ["notes"]),
  /** The number that the order has with whoever buys. */
  purchaseOrder: OptionalCode,
  /** The value of the way by which it is paid. There is none for what costs nothing. */
  way: Schema.NullOr(Schema.String),
  /** Whether what it is paid with is kept, if that way can do that. */
  keeps: Schema.Boolean,
  /** What is asked of each product, by its ID in the basket. */
  products: Schema.Record(Schema.String, Schema.Struct({ questions: Questions })),
  /**
   * The passwords among it. Nobody is asked for them where somebody else decides about the order, who could not read
   * them.
   */
  passwords: Schema.Record(Schema.String, Schema.Struct({ questions: Questions })),
  /** What the registry of each domain asks, by its name. */
  domains: Schema.Record(Schema.String, Schema.Struct({ questions: Questions })),
  isAgreed: Agreed,
  /** Whether it is to begin before the time is over in which a private customer can withdraw. */
  beginsAtOnce: Schema.Boolean,
});
export type OrderWritten = typeof OrderInput.Encoded;

/**
 * What a browser keeps of it until it is sent. Answers and passwords are not among it: any of them may be a secret, so they
 * are asked for again.
 */
export const orderedIn = <Whole>(order: Cell<OrderWritten, Whole>): ReadonlyArray<Cell<string, Whole>> => [
  at(order, "notes"),
  at(order, "purchaseOrder"),
  inNotation(at(order, "way"), orNone),
  ...Array.map(["keeps", "isAgreed", "beginsAtOnce"] as const, (box) => inNotation(at(order, box), ticked)),
];

/** The same without a way to pay that is not offered for this order. */
export const keptFor = (kept: Kept | null, ways: ReadonlyArray<OrderWay>): Kept | null =>
  kept === null || kept.texts === null
    ? kept
    : {
        ...kept,
        texts: Record.filter(
          kept.texts,
          (text, path) => path !== "order.way" || text === "" || wayIn(ways, text) !== null,
        ),
      };

/** A payment method that is kept, or a way to pay that the operator offers. */
export const OrderWay = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  gateway: GatewayName,
  payMethodId: Schema.NullOr(PayMethodId),
  /** What can become of what it is paid with. */
  keeps: Keepable,
  /** How soon the money is there, if that is known, and what the provider wants to be said. */
  about: Schema.Array(Schema.String),
  /** The form of its provider that can stand beside the order. */
  fields: Schema.NullOr(ProviderFields),
});
export type OrderWay = typeof OrderWay.Type;

/** What stands beside the fields: the cart as it was priced, for whom, who brought the customer, and what they can pay with. */
export const Ordering = Schema.Struct({
  ids: Schema.Array(Schema.String),
  cart: KeptCart,
  ...Struct.pick(Placement.fields, ["acceptedTerms", "link", "referrer", "registrant"]),
  total: Amount,
  ways: Schema.Array(OrderWay),
  /** Whether it is what the basket holds, which is empty once that is ordered. */
  isBasket: Schema.Boolean,
});

const aboutOf = (words: Wording, arrivesIn: WayToPay["arrivesIn"], notice = ""): ReadonlyArray<string> =>
  Array.filter([arrivalOf(words, arrivesIn), notice], String.isNonEmpty);

/** The ways that take the order, and what is kept with any of them, which comes first, as it takes the least work. */
export const orderWays = (
  words: Wording,
  methods: ReadonlyArray<PayMethodView>,
  ways: ReadonlyArray<WayToOrder>,
  /** Whether whoever orders may pay for it as well. */
  mayPay: boolean,
): ReadonlyArray<OrderWay> => [
  ...Array.map(
    Array.filter(methods, (method) => Array.some(ways, ({ gateway }) => gateway === method.gateway)),
    (method) => ({
      value: method.id,
      label: methodName(method),
      gateway: method.gateway,
      payMethodId: method.id,
      keeps: "nothing" as const,
      fields: null,
      about: aboutOf(
        words,
        Option.getOrNull(Array.findFirst(ways, ({ gateway }) => gateway === method.gateway))?.arrivesIn ?? null,
      ),
    }),
  ),
  ...Array.map(ways, (way) => ({
    value: way.gateway,
    label: ownWayName(way, words) ?? moduleName(way.gateway, words.naming),
    gateway: way.gateway,
    payMethodId: null,
    keeps: way.keeps,
    fields: mayPay ? way.fields : null,
    about: aboutOf(words, way.arrivesIn, gatewayNotice(way.gateway, words.naming)),
  })),
];

export const wayIn = (ways: ReadonlyArray<OrderWay>, chosen: string | null): OrderWay | null =>
  Option.getOrNull(Array.findFirst(ways, ({ value }) => value === chosen));

/** The way that an order is paid in, once it was chosen. */
export const ChosenWay = Schema.Struct({
  ...OrderWay.fields,
  /** Whether they want what they pay with to be kept. */
  isKept: Schema.Boolean,
});
export type ChosenWay = typeof ChosenWay.Type;

export const wayChosen = (
  ways: ReadonlyArray<OrderWay>,
  { keeps, way }: Pick<typeof OrderInput.Type, "keeps" | "way">,
): ChosenWay | null => {
  const chosen = wayIn(ways, way);
  return chosen === null ? null : { ...chosen, isKept: keeps && chosen.keeps !== "nothing" };
};

const nothing = { questions: [] };

const saidOf = <A>(all: Readonly<Record<string, A>>, key: string | undefined) =>
  Option.getOrElse(key === undefined ? Option.none<A>() : Record.get(all, key), () => nothing);

/** The order as it is placed, with every answer at what it is about. A code that does not count is not a part of it. */
export const placementOf = (
  { beginsAtOnce, domains, notes, passwords, products, purchaseOrder, way }: typeof OrderInput.Type,
  { cart, ids, registrant, total, ways, ...brought }: Omit<typeof Ordering.Type, "isBasket">,
): FirstOrder["order"] => ({
  registrant,
  beginsAtOnce,
  gateway: wayIn(ways, way)?.gateway ?? null,
  notes,
  purchaseOrder,
  ...brought,
  total,
  cart: {
    ...cart,
    products: Array.map(cart.products, (product, index) => ({
      ...product,
      answers: answersOf(Array.flatMap([products, passwords], (asked) => saidOf(asked, ids[index]).questions)),
    })),
    domains: Array.map(cart.domains, (domain) => ({
      ...domain,
      answers: answersOf(saidOf(domains, domain.name).questions),
    })),
  },
});

/** What costs nothing today can still cost something later, such as after a trial. */
export const isPaidFor = ({ later, total }: Pick<CartQuote, "later" | "total">): boolean =>
  total > 0 || Array.isReadonlyArrayNonEmpty(later);

const asking = (fields: ReadonlyArray<AskedField>) => ({
  questions: Array.map(fields, (field) => questionOf(field)),
});

/** What an order begins with. They pay as they did the last time, or in the way that stands first. */
export const beginningOrder = (
  { ids, quote }: Pick<Priced, "ids"> & { readonly quote: Pick<CartQuote, "domains" | "later" | "products" | "total"> },
  ways: ReadonlyArray<OrderWay>,
  {
    gateway = null,
    isForQuote = false,
    frame,
  }: {
    readonly gateway?: GatewayName | null | undefined;
    /** The rules are accepted with the quote then, and not when it is made. */
    readonly isForQuote?: boolean;
    readonly frame: Pick<FrameView, "terms">;
  },
): OrderWritten => {
  const products = Array.zipWith(ids, quote.products, (id, { fields }) => {
    const [passwords, others] = Array.partition(fields, (field) =>
      field.shape._tag === "Password" ? Result.succeed(field) : Result.fail(field),
    );
    return { id, others, passwords };
  });
  return {
    way: isPaidFor(quote)
      ? Array.findFirst(ways, (way) => way.gateway === gateway).pipe(
          Option.orElse(() => Array.head(ways)),
          Option.match({ onNone: () => null, onSome: ({ value }) => value }),
        )
      : null,
    // That is agreed to, and never taken for granted.
    keeps: false,
    notes: "",
    purchaseOrder: "",
    products: Record.fromEntries(Array.map(products, ({ id, others }) => [id, asking(others)])),
    passwords: isForQuote
      ? {}
      : Record.fromEntries(Array.map(products, ({ id, passwords }) => [id, asking(passwords)])),
    domains: Record.fromEntries(Array.map(quote.domains, ({ fields, name }) => [name, asking(fields)])),
    isAgreed: isForQuote || frame.terms === null,
    beginsAtOnce: false,
  };
};
