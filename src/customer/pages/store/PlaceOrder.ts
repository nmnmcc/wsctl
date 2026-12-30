/** What the checkout ends with: what is in the form is ordered, or a quote is made of it. */
import { Effect, Schema, Struct } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { Command } from "effect/ui";

import { changing } from "#components/Everything";
import { Failure } from "#components/Failure";
import * as Form from "#components/Form";
import { QuoteId } from "#domain/Ids";
import { OrderToQuote, Placed, Placement } from "#domain/Orders";
import { SiteLead } from "#domain/SiteLeads";

import { CustomerClient } from "../../Client.ts";
import { losing, ordering } from "./BesideOrder.ts";
import { HandedOn } from "./HandOn.ts";
import { ChosenWay, orderedIn, Ordering, OrderInput, placementOf, wayChosen } from "./Ordering.ts";

export const Wanted = Schema.TaggedUnion({
  Order: { placement: Schema.toType(Placement) },
  Quote: { order: Schema.toType(OrderToQuote) },
});
export type Wanted = typeof Wanted.Type;

const { Ordered, Quoted } = Schema.TaggedUnion({ Ordered: { placed: Placed }, Quoted: { id: QuoteId } }).cases;

/** The same order for whoever has it handed on to them, if somebody does. */
export const wantedFrom = (placement: Placement, handedOn: HandedOn | null): Wanted => {
  if (handedOn === null) return Wanted.cases.Order.make({ placement });
  if (handedOn._tag === "Link") {
    const payer = Struct.omit(handedOn, ["_tag"]);
    return Wanted.cases.Order.make({ placement: { ...placement, gateway: null, payer } });
  }
  return Wanted.cases.Quote.make({
    order: {
      ...Struct.pick(placement, ["link", "notes", "referrer", "registrant", "total"]),
      ...Struct.omit(handedOn, ["_tag"]),
      cart: Struct.pick(placement.cart, ["domains", "products", "promotion"]),
    },
  });
};

export class PlaceOrder extends Command.Service<PlaceOrder>()("customer/PlaceOrder", {
  args: {
    wanted: Wanted,
    /** With what it is paid at once, if the form for that stands beside it. */
    way: Schema.NullOr(ChosenWay),
    ...Struct.pick(Ordering.fields, ["isBasket"]),
  },
  success: Schema.toType(Schema.Union([Ordered, Quoted])),
  error: Failure,
  ...changing,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { orders, quotes } = yield* CustomerClient;
      const placing = yield* ordering;
      return ({ isBasket, wanted, way }) =>
        wanted._tag === "Order"
          ? placing(way, isBasket, orders.place({ payload: wanted.placement }).pipe(HttpApiClientError.wrap)).pipe(
              Effect.map((placed) => Ordered.make({ placed })),
            )
          : quotes.make({ payload: wanted.order }).pipe(
              Effect.map((id) => Quoted.make({ id })),
              HttpApiClientError.wrap,
            );
    }),
  );
}

/** The order of whoever has an account. */
export const OrderForm = Form.about(
  "OrderForm",
  Schema.Struct({
    ...Ordering.fields,
    handedOn: Schema.NullOr(HandedOn),
    leadsTo: Schema.NullOr(SiteLead),
  }),
  {
    input: Schema.Struct({ order: OrderInput }),
    command: PlaceOrder,
    args: ({ order }, { handedOn, leadsTo, ...told }) => ({
      wanted: wantedFrom({ ...placementOf(order, told), ...(leadsTo === null ? {} : { leadsTo }) }, handedOn),
      way: handedOn === null ? wayChosen(told.ways, order) : null,
      isBasket: told.isBasket,
    }),
    keeps: (whole) => orderedIn(Form.at(whole, "order")),
    loses: ({ order }, { ways }, isUnderway) => losing(wayChosen(ways, order), isUnderway),
  },
);
