import { Effect, Stream, Struct } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { mayAccess } from "#domain/Access";
import { CurrentVisitor } from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import { StoreRules } from "#domain/Site";
import type { ListLook } from "#domain/Store";

import { directions } from "../Directions.ts";
import * as Limits from "../Limits.ts";
import { inquiry, Office } from "../Operation.ts";
import * as SiteClosings from "../SiteClosings.ts";
import * as StockWaits from "../StockWaits.ts";
import * as Store from "../Store.ts";
import { namedForCustomers, siteView } from "../Surroundings.ts";
import * as TaxIds from "../TaxIds.ts";
import * as TermsOfService from "../TermsOfService.ts";
import * as WithdrawalRights from "../WithdrawalRights.ts";

/** Whoever looks at the store, and how. */
const visitorWith = (look: ListLook) =>
  Effect.map(CurrentVisitor, ({ customer }) => ({
    ...Struct.pick(look, ["language", "currency", "country", "region", "prices"]),
    customerId: customer?.id ?? null,
  }));

/** More than anybody changes their cart within an hour. */
const carts: Limits.Limit = { limit: 300, window: "1 hour" };

export const StoreLive = HttpApiBuilder.group(Api, "store", (handlers) =>
  handlers.handleAll({
    rules: ({ query }) =>
      inquiry(
        Effect.gen(function* () {
          const { settings } = yield* Office;
          const site = yield* siteView(settings, yield* namedForCustomers(null), yield* SiteClosings.standing);
          const rules = yield* TermsOfService.rules(query.language ?? settings.language);
          return Struct.pick({ ...site, ...rules }, Struct.keys(StoreRules.fields));
        }),
      ),
    front: ({ query }) => Effect.flatMap(visitorWith(query), (visitor) => inquiry(Store.front(visitor))),
    section: ({ params, query }) =>
      Effect.flatMap(visitorWith(query), (visitor) => inquiry(Store.section(params.slug, visitor))),
    product: ({ params, query }) =>
      Effect.flatMap(visitorWith(query), (visitor) => inquiry(Store.product(params.slug, visitor))),
    bundle: ({ params, query }) =>
      Effect.flatMap(visitorWith(query), (visitor) => inquiry(Store.bundle(params.slug, visitor))),
    recommended: ({ query: { products, ...look } }) =>
      Effect.flatMap(visitorWith(look), (visitor) => inquiry(Store.recommended(products, visitor))),
    directions: ({ params, query }) => directions(params.id, query.name),
    extensions: ({ query }) => Effect.flatMap(visitorWith(query), (visitor) => inquiry(Store.extensions(visitor))),
    findDomains: ({ query }) => Effect.flatMap(visitorWith(query), (visitor) => Store.findDomains(query, visitor)),
    followDomains: Effect.fnUntraced(function* ({ query }) {
      const services = yield* Effect.context<Effect.Services<ReturnType<typeof Store.findDomains>>>();
      return Stream.provideContext(yield* Store.followDomains(query, yield* visitorWith(query)), services);
    }),
    followNames: Effect.fnUntraced(function* ({ payload: { names }, query }) {
      const services = yield* Effect.context<Effect.Services<ReturnType<typeof Store.findDomains>>>();
      return Stream.provideContext(yield* Store.followNames(names, yield* visitorWith(query)), services);
    }),
    suggestDomains: ({ query }) =>
      Effect.flatMap(visitorWith(query), (visitor) => Store.suggestDomains(query, visitor)),
    whois: ({ params }) => Store.whois(params.name),
    awaitStock: ({ params, payload }) => StockWaits.invite(params.id, payload),
    confirmWait: ({ payload }) => StockWaits.confirm(payload.token),
    withdrawalTerms: ({ query }) => inquiry(WithdrawalRights.terms(query.language)),
    keptStock: ({ params }) => inquiry(StockWaits.kept(params.id)),
    quote: ({ payload: { isUndecided = false, stranger, ...cart }, query }) =>
      Effect.gen(function* () {
        const visitor = yield* visitorWith(query);
        const { customer, ip } = yield* CurrentVisitor;
        // Of whom it is known where they are, a service may be asked what the taxes are, and be paid for that.
        if (stranger !== undefined || visitor.customerId !== null) {
          yield* Limits.allow(["cart", visitor.customerId ?? Limits.visitorOf(ip)], carts);
        }
        // An account says who has it, whatever a page still tells besides.
        const taxed =
          stranger === undefined || visitor.customerId !== null
            ? {}
            : yield* TaxIds.vouch({ address: stranger, taxId: stranger.taxId });
        const seesCredit = customer !== null && mayAccess(customer, "billing");
        return yield* inquiry(Store.quote(cart, { ...visitor, ...taxed, isUndecided, seesCredit }));
      }),
  }),
);
