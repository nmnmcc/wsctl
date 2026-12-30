/** What a promotion would do to an order, for staff who are still writing it. */
import { Array, Effect, Result, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as Cycle from "#domain/Cycle";
import { PromotionCode, type PromotionTrial, type PromotionTrialResult } from "#domain/Promotions";
import { type Extension, HostName } from "#domain/Text";

import { Office } from "./Operation.ts";
import * as Pricing from "./Pricing.ts";
import * as Store from "./Store.ts";

const lowered = (listed: Amount.Amount, off: Amount.Amount) => ({ listed, off, price: Amount.subtract(listed, off) });

/** Its lines name a promotion, and this one has no code yet. */
const noCode = PromotionCode.make("TRIAL");

/** A name of no meaning, as the price of a domain is that of its extension. */
const nameIn = (extension: Extension) => HostName.make(`example${extension}`);

const together = <A>(all: ReadonlyArray<A>, amountOf: (one: A) => Amount.Amount) =>
  Amount.sumAll(Array.map(all, amountOf));

/** What the buyer is charged of a price of the list. */
const charge = (price: Amount.Amount, { product }: Pricing.PricedService, buyer: Pricing.Buyer) =>
  Pricing.charged({ price, setup: Amount.zero }, buyer, product).price;

/** What the renewals of the services cost, for each cycle first with the promotion and then without. */
const renewalsOf = (
  services: ReadonlyArray<Pricing.PricedService>,
  promotion: Pricing.Promotion | null,
  buyer: Pricing.Buyer,
): PromotionTrialResult["renewals"] =>
  Array.flatMap(Cycle.Recurring.literals, (cycle) => {
    const all = Array.filter(services, (service) => service.cycle === cycle);
    const [first] = all;
    const due = first?.period?.end;
    if (first === undefined || due === undefined) return [];
    const cost = (nth: number) => {
      const listed = together(all, (service) => charge(service.fees.price, service, buyer));
      const price = together(all, (service) => {
        const { fees, product } = service;
        const off =
          promotion === null ? Amount.zero : Pricing.offRenewal(promotion, product, service, nth, buyer.currency);
        return charge(Amount.subtract(fees.price, off), service, buyer);
      });
      return { listed, off: Amount.subtract(listed, price), price };
    };
    const dueOf = (nth: number) => Cycle.after(cycle, due, nth - 1, first.anchorDay);
    const count = promotion?.recurring === true ? promotion.renewals : null;
    return count === null || cost(1).off === 0
      ? [{ cycle, times: null, from: due, until: null, ...cost(1) }]
      : [
          { cycle, times: count, from: due, until: dueOf(count), ...cost(1) },
          { cycle, times: null, from: dueOf(count + 1), until: null, ...cost(count + 1) },
        ];
  });

/** Prices the order as the store would on that day, with the promotion if whoever orders could use it. */
export const tryOut = Effect.fn("PromotionTrials.tryOut")(function* (trial: PromotionTrial) {
  const office = yield* Office;
  const { buyer: who, domains, on, products, promotion: terms } = trial;
  const draft = {
    ...terms,
    id: null,
    code: noCode,
    isStopped: false,
    maxUses: null,
    oncePerCustomer: false,
    products: Array.map(terms.products, (id) => ({ id })),
    groups: Array.map(terms.groups, (id) => ({ id })),
  };
  const reckoned = Effect.gen(function* () {
    const { language } = office.settings;
    const { buyer: found, currency } = yield* Store.shopperOf(
      who._tag === "Customer"
        ? { customerId: who.customerId, language }
        : {
            customerId: null,
            language,
            currency: who.currency,
            ...(who.country === null ? {} : { country: who.country }),
          },
    );
    // Staff try it with what is not in the store yet, too.
    const buyer = { ...found, seesHidden: true };
    const usable = yield* Pricing.expectUsable(draft, buyer, on).pipe(Pricing.judged("promotion"));
    const promotion = Result.isSuccess(usable) ? draft : null;
    const quoted = yield* Pricing.quoted(
      {
        products: Array.map(products, ({ addons, cycle, productId }) => ({
          productId,
          parentId: null,
          quantity: 1,
          cycle,
          domain: null,
          choices: [],
          addons: Array.map(addons, (addon) => ({ productId: addon, quantity: 1 })),
        })),
        domains: Array.map(domains, ({ extension, kind, years }) => ({
          name: nameIn(extension),
          kind,
          years,
          authCode: null,
          extras: [],
          nameservers: [],
          language: null,
        })),
        promotion,
        // What plugins make of a whole cart is not what the promotion does.
        adjustments: [],
      },
      buyer,
      [],
    );
    const services = Array.flatMap(yield* Effect.forEach(quoted.products, Effect.fromResult), (item) => [
      item,
      ...item.addons,
    ]);
    const names = yield* Effect.forEach(quoted.domains, Effect.fromResult);
    const rule = Result.isFailure(usable)
      ? usable.failure
      : Result.isFailure(quoted.promotion)
        ? quoted.promotion.failure
        : null;
    return {
      currency,
      rule: rule?.rule ?? null,
      items: [
        ...Array.map(services, ({ cycle, fees, firstAmount, firstDiscount, product }) => ({
          what: { _tag: "Product", name: product.name, cycle } as const,
          ...lowered(Amount.sum(firstAmount, firstDiscount), firstDiscount),
          setup: Pricing.charged({ price: Amount.zero, setup: fees.setup }, buyer, product).setup,
        })),
        ...Array.map(names, ({ firstAmount, firstDiscount, item: { kind, years }, tld }) => ({
          what: { _tag: "Domain", extension: tld.tld, kind, years } as const,
          ...lowered(Amount.sum(firstAmount, firstDiscount), firstDiscount),
          setup: Amount.zero,
        })),
      ],
      taxes: Array.map(quoted.taxes, Struct.pick(["amount", "name"])),
      taxInclusive: quoted.taxInclusive,
      total: quoted.totals.total,
      renewals: renewalsOf(services, promotion, buyer),
    } satisfies PromotionTrialResult;
  });
  return yield* Effect.provideService(reckoned, Office, { ...office, today: on });
});
