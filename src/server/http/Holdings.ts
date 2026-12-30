import { inArray, or } from "drizzle-orm";
import { Array, Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import type { Amount } from "#domain/Amount";
import { CurrentStaff } from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import type { CalendarDate } from "#domain/CalendarDate";
import { isRecurring } from "#domain/Cycle";
import { agree } from "#domain/Discount";
import { type Handover, type HoldingsOrder, type HoldingsRefusals, HoldingsWork, needOfWork } from "#domain/Holdings";
import type { DomainId, ServiceId } from "#domain/Ids";
import { grants } from "#domain/Permission";

import * as CustomerProducts from "../CustomerProducts.ts";
import { Database } from "../database/Database.ts";
import * as tables from "../database/schema/index.ts";
import * as Domains from "../Domains.ts";
import * as Holdings from "../Holdings.ts";
import { refuse } from "../Ledger.ts";
import { inquiry, operation } from "../Operation.ts";
import { isGuaranteed, type Priced } from "../PlannedPrices.ts";
import * as Provisioning from "../Provisioning.ts";
import * as Registration from "../Registration.ts";
import * as Services from "../Services.ts";
import * as Several from "../Several.ts";
import * as Upgrades from "../Upgrades.ts";
import { permitted } from "./Access.ts";
import { explained } from "./Elsewhere.ts";

const unfit = refuse("work_not_fitting");

/** Refuses to make something dearer whose price is guaranteed, as nobody looks at each of many. */
const sparing = (now: Priced, start: CalendarDate | null, amount: Amount) =>
  start !== null && amount > now.recurringAmount && isGuaranteed(now, start) ? refuse("price_guaranteed") : Effect.void;

/** Does it to a service. */
const onService = (wanted: HoldingsWork) => (id: ServiceId) => {
  const own = Services.withOwnerOf(id);
  const revise = <E, R>(change: (service: Services.Service) => Effect.Effect<Services.Values, E, R>) =>
    operation(
      own(
        Effect.flatMap(Services.serviceOf(id), (service) =>
          Effect.flatMap(change(service), (values) => Services.revise(service, values)),
        ),
      ),
    );
  // Only what recurs has a price for each period and a day on which it is due.
  const ofRecurring = <E, R>(change: (service: Services.Service) => Effect.Effect<Services.Values, E, R>) =>
    revise((service) => Effect.andThen(isRecurring(service.cycle) ? Effect.void : unfit, change(service)));
  // oxlint-disable-next-line effecttsgo/unnecessary-effect-gen -- Each kind of work fails and needs differently, and only a generator joins that.
  return Effect.gen(function* () {
    return yield* HoldingsWork.match(wanted, {
      ServiceStatus: ({ status }) => revise(() => Effect.succeed({ status })),
      DomainStatus: () => unfit,
      Gateway: ({ gateway }) => revise(() => Effect.succeed({ gateway, payMethodId: null })),
      Price: ({ amount }) =>
        ofRecurring((service) =>
          Effect.as(sparing(service, service.nextInvoice, amount), { recurringAmount: agree(amount) }),
        ),
      GuaranteePrice: ({ until }) => ofRecurring(() => Effect.succeed({ priceGuaranteedUntil: until })),
      Cycle: ({ amount, cycle }) =>
        ofRecurring((service) =>
          amount === null
            ? Effect.map(Upgrades.listedIn(service, cycle), (recurringAmount) => ({ cycle, recurringAmount }))
            : Effect.succeed({ cycle, recurringAmount: agree(amount) }),
        ),
      NextDue: ({ on }) => ofRecurring(() => Effect.succeed(Services.dueOn(on))),
      Spare: ({ until }) => revise(() => Effect.succeed({ spareUntil: until })),
      Panel: ({ work }) =>
        Effect.flatMap(inquiry(Services.subjectOf(id)), (subject) => explained(Provisioning.work(subject, work))),
      AutoRenew: () => unfit,
      Registrar: () => unfit,
      Remove: () => operation(own(Services.remove(id))),
    });
  });
};

/** Does it to a domain. */
const onDomain = (wanted: HoldingsWork) => (id: DomainId) => {
  const own = Domains.withOwnerOf(id);
  const reviseBy = <E, R>(change: (domain: Domains.Domain) => Effect.Effect<Domains.Values, E, R>) =>
    operation(
      own(
        Effect.flatMap(Domains.domainOf(id), (domain) =>
          Effect.flatMap(change(domain), (values) => Domains.revise(domain, values)),
        ),
      ),
    );
  const revise = (values: Domains.Values) => reviseBy(() => Effect.succeed(values));
  // oxlint-disable-next-line effecttsgo/unnecessary-effect-gen -- Each kind of work fails and needs differently, and only a generator joins that.
  return Effect.gen(function* () {
    return yield* HoldingsWork.match(wanted, {
      ServiceStatus: () => unfit,
      DomainStatus: ({ status }) => revise({ status }),
      Gateway: ({ gateway }) => revise({ gateway }),
      Price: ({ amount }) =>
        reviseBy((domain) =>
          Effect.as(sparing(domain, domain.nextInvoice, amount), { recurringAmount: agree(amount) }),
        ),
      GuaranteePrice: ({ until }) => revise({ priceGuaranteedUntil: until }),
      Cycle: () => unfit,
      NextDue: ({ on }) => revise(Domains.dueOn(on)),
      Spare: () => unfit,
      Panel: () => unfit,
      AutoRenew: ({ isAutomatic }) => operation(own(Domains.setAutoRenew(id, isAutomatic))),
      Registrar: ({ work }) =>
        Effect.flatMap(inquiry(Domains.subjectOf(id)), (subject) => explained(Registration.run(subject, work))),
      Remove: () => operation(own(Domains.remove(id))),
    });
  });
};

/** Whether it says what something costs, in a currency that nobody has named. */
const hasAmount = (wanted: HoldingsWork) =>
  wanted._tag === "Price" || (wanted._tag === "Cycle" && wanted.amount !== null);

/** An amount is in the currency of the accounts, so they must have the same one. */
const inOneCurrency = Effect.fnUntraced(function* (chosen: Pick<HoldingsOrder, "domains" | "services">) {
  const { read } = yield* Database;
  const { customers, domains, services } = tables;
  const ownersOf = [
    read.select({ id: services.customerId }).from(services).where(inArray(services.id, chosen.services)),
    read.select({ id: domains.customerId }).from(domains).where(inArray(domains.id, chosen.domains)),
  ];
  const found = yield* read
    .selectDistinct({ currency: customers.currency })
    .from(customers)
    .where(or(...Array.map(ownersOf, (owners) => inArray(customers.id, owners))));
  return found.length > 1 ? yield* refuse("accounts_currency_differs") : undefined;
});

/** Each one is an operation by itself, so that one that refuses keeps no other from it. */
export const work = Effect.fn("Holdings.work")(function* ({ domains, services, work: wanted }: HoldingsOrder) {
  if (hasAmount(wanted)) yield* inquiry(inOneCurrency({ domains, services }));
  const refused: HoldingsRefusals = [
    ...(yield* Several.each(services, onService(wanted))),
    ...(yield* Several.each(domains, onDomain(wanted))),
  ];
  return refused;
});

const mayMoveTickets = Effect.map(CurrentStaff, ({ session }) => grants(session.permissions, "support.change"));

/** Tickets are moved only by staff who may do that with any one of them. */
const mayGive = ({ tickets }: Handover) =>
  Array.isReadonlyArrayNonEmpty(tickets) ? permitted("support.change") : Effect.void;

export const HoldingsLive = HttpApiBuilder.group(Api, "holdings", (handlers) =>
  handlers.handleAll({
    ofCustomer: ({ params, query }) => inquiry(CustomerProducts.list(params.id, query)),
    summary: ({ params, query }) => inquiry(CustomerProducts.summary(params.id, query)),
    work: ({ payload }) => Effect.andThen(permitted(needOfWork(payload.work)), work(payload)),
    withService: ({ params }) =>
      Effect.flatMap(mayMoveTickets, (mayMove) => inquiry(Holdings.withService(params.id, mayMove))),
    withDomain: ({ params }) =>
      Effect.flatMap(mayMoveTickets, (mayMove) => inquiry(Holdings.withDomain(params.id, mayMove))),
    handOver: ({ payload }) => Effect.andThen(mayGive(payload), operation(Holdings.give(payload))),
    foreseeHandover: ({ payload }) => Effect.andThen(mayGive(payload), Holdings.foresee(payload)),
  }),
);
