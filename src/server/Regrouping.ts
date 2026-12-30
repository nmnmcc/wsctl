/** Putting customers into another group, and what that changes for them. */
import { Array, Effect, Equal, HashMap, Number, Option, Record, Struct } from "effect";

import type { GroupChange, GroupPrices, GroupSaving, GroupView, Regrouping } from "#domain/Accounts";
import * as Amount from "#domain/Amount";
import { isRecurring, monthsOf } from "#domain/Cycle";
import type { CustomerGroupId, CustomerId } from "#domain/Ids";
import { convert, type Money } from "#domain/Money";
import { size } from "#domain/Page";
import * as Rate from "#domain/Rate";
import type { ProductName } from "#domain/Reference";
import type { Taxable } from "#domain/Tax";
import { GroupTerm } from "#domain/Terms";
import { LiveDomainStatus, LiveServiceStatus, OpenCustomerStatus } from "#domain/Vocabulary";

import * as Accounts from "./Accounts.ts";
import * as Currencies from "./Currencies.ts";
import { Database } from "./database/Database.ts";
import type { domains, services } from "./database/schema/index.ts";
import { nextPrice, withIncluded } from "./IncludedDomains.ts";
import { mailCustomer } from "./Jobs.ts";
import { Account, asked } from "./Operation.ts";
import { itemName, itemTaxable, ofPayer, ofProduct, ofService, type Payer, payerFrom } from "./Reference.ts";
import * as Renewals from "./Renewals.ts";
import * as Taxes from "./Taxes.ts";
import { ofTerms } from "./Terms.ts";

type Agreed = { readonly [Term in GroupTerm]: boolean };

/** What holds for a customer only because of the group that they leave. */
const lost = (own: Agreed, from: Agreed | null, to: Agreed | null) =>
  Array.filter(GroupTerm.literals, (term) => from?.[term] === true && !own[term] && to?.[term] !== true);

const groupOf = Effect.fnUntraced(function* (id: CustomerGroupId | null) {
  const { read } = yield* Database;
  return id === null ? null : yield* asked(read.query.customerGroups.findFirst({ where: { id } }));
});

/** Puts the customer into a group, or takes them out of theirs. */
export const move = Effect.fn("Regrouping.move")(function* ({ groupId, keepsTerms }: typeof Regrouping.Type) {
  const { customer } = yield* Account;
  if (keepsTerms) {
    const kept = lost(customer, yield* groupOf(customer.groupId), yield* groupOf(groupId));
    yield* Accounts.agree(Record.fromIterableWith(kept, (term) => [term, true]));
  }
  yield* Accounts.join(groupId);
});

/** Customers with all that renews for them, and with everything that decides what they pay for that. */
const ofRegular = {
  columns: {
    ...ofPayer.columns,
    ...ofTerms,
  },
  with: {
    ...ofPayer.with,
    group: true as const,
    services: {
      where: { status: { in: [...LiveServiceStatus.literals] } },
      columns: { ...ofService.columns, cycle: true as const, quantity: true as const, recurringAmount: true as const },
      with: { product: { columns: { ...ofProduct.columns, taxable: true as const, taxClassId: true as const } } },
      orderBy: { id: "asc" as const },
    },
    domains: {
      where: { status: { in: [...LiveDomainStatus.literals] } },
      columns: {
        name: true as const,
        nextInvoice: true as const,
        recurringAmount: true as const,
        years: true as const,
      },
      extras: withIncluded,
      orderBy: { id: "asc" as const },
    },
  },
};

type Service = Pick<typeof services.$inferSelect, "custom" | "cycle" | "quantity" | "recurringAmount"> & {
  readonly product: (Taxable & Pick<typeof ProductName.Type, "name">) | null;
};

interface Regular extends Payer {
  readonly services: ReadonlyArray<Service>;
  readonly domains: ReadonlyArray<
    Parameters<typeof nextPrice>[0] & Pick<typeof domains.$inferSelect, "name" | "years">
  >;
}

/** What somebody would pay in a month for all that renews, in a group with some discount or in none. */
const inMonth = Effect.gen(function* () {
  const taxedAs = yield* Taxes.ofDomains;
  const taxation = yield* Taxes.now;
  return ({ domains: names, services: held, ...payer }: Regular, group: Payer["group"]): Money => {
    const { due, money } = payerFrom({ ...payer, group }, taxation);
    return money(
      Amount.sumAll([
        ...Array.flatMap(held, ({ cycle, recurringAmount, ...service }) =>
          isRecurring(cycle)
            ? [Amount.scale(due(recurringAmount, itemTaxable(service)).amount, 1, monthsOf(cycle))]
            : [],
        ),
        ...Array.map(names, (domain) =>
          Amount.scale(due(nextPrice(domain), taxedAs(domain.name)).amount, 1, domain.years * 12),
        ),
      ]),
    );
  };
});

/** What some customers pay in a month for all that renews, now and in another group, and which terms end for them. */
export const foresee = Effect.fn("Regrouping.foresee")(function* (
  ids: ReadonlyArray<CustomerId>,
  groupId: CustomerGroupId | null,
) {
  const { read } = yield* Database;
  const priceIn = yield* inMonth;
  const group = yield* groupOf(groupId);
  const found = yield* read.query.customers.findMany({
    ...ofRegular,
    where: { id: { in: [...ids] } },
  });
  return Array.map(found, (customer) => ({
    id: customer.id,
    before: priceIn(customer, customer.group),
    after: priceIn(customer, group),
    lost: lost(customer, customer.group, group),
  }));
});

/** What everybody in a group pays in a month without its discount, with it, and with another one. */
const priced = Effect.fnUntraced(function* (group: GroupView, discount: Rate.Rate) {
  const { read } = yield* Database;
  const priceIn = yield* inMonth;
  const members = yield* read.query.customers.findMany({
    ...ofRegular,
    where: { groupId: group.id, status: { in: [...OpenCustomerStatus.literals] } },
    orderBy: { name: "asc", id: "asc" },
  });
  return Array.map(members, (customer) => {
    const before = priceIn(customer, group);
    const after = priceIn(customer, { ...group, discount });
    const list = priceIn(customer, { ...group, discount: Rate.zero });
    return { customer, list, before, after, isOther: before.amount !== after.amount };
  });
});

/** What renews for somebody, with how many there are of each. */
const heldBy = ({ services: held }: Regular) =>
  Array.map(
    Array.dedupeWith(held, (one, other) => Equal.equals(itemName(one), itemName(other))),
    (first) => ({
      name: itemName(first),
      count: Number.sumAll(
        Array.flatMap(held, (one) => (Equal.equals(itemName(one), itemName(first)) ? [one.quantity] : [])),
      ),
    }),
  );

/** What the customers of a group pay in a month, and what they would with another discount. */
export const pricesOf = Effect.fn("Regrouping.pricesOf")(function* (id: CustomerGroupId, wanted?: Rate.Rate) {
  const group = yield* Accounts.getGroup(id);
  const all = yield* priced(group, wanted ?? group.discount);
  const own = yield* Currencies.standard;
  const currencies = yield* Currencies.list;
  const totalOf = (which: "after" | "before" | "list"): Money => ({
    amount: Amount.sumAll(
      Array.flatMap(all, ({ [which]: { amount, currency } }) =>
        Array.map(
          Array.filter(currencies, ({ code }) => code === currency.code),
          (one) => convert(amount, one, own),
        ),
      ),
    ),
    currency: Struct.pick(own, ["code", "decimals"]),
  });
  const first = Array.take(all, size);
  const days = yield* Renewals.nextInvoices(Array.map(first, ({ customer }) => customer.id));
  return {
    entries: Array.map(first, ({ after, before, customer, list }) => ({
      customer: Struct.pick(customer, ["id", "name"]),
      holds: heldBy(customer),
      nextInvoiceOn: Option.getOrNull(HashMap.get(days, customer.id)),
      list,
      before,
      after,
    })),
    total: { list: totalOf("list"), before: totalOf("before"), after: totalOf("after") },
    mails: Array.countBy(all, ({ isOther }) => isOther),
  } satisfies GroupPrices;
});

/** Changes a group, and tells those who pay something else because of another discount if staff want that. */
export const edit = Effect.fn("Regrouping.edit")(function* (
  id: CustomerGroupId,
  { tellsCustomers, ...input }: GroupChange,
) {
  const group = yield* Accounts.getGroup(id);
  const all = tellsCustomers ? yield* priced(group, input.discount) : [];
  yield* Accounts.editGroup(id, input);
  yield* Effect.forEach(
    Array.filter(all, ({ isOther }) => isOther),
    ({ customer: { id: customerId } }) =>
      mailCustomer(customerId, { _tag: "DiscountChanged", customerId, before: group.discount, after: input.discount }),
    { discard: true },
  );
});

/** A customer with all that renews for them, for a mail about what it costs. */
export const regularOf = Effect.fn("Regrouping.regularOf")(function* (id: CustomerId) {
  const { read } = yield* Database;
  return yield* asked(read.query.customers.findFirst({ ...ofRegular, where: { id } }));
});

/** What the discount of each group with customers takes off in a month, which is what they would pay more in none. */
export const savings = Effect.gen(function* () {
  const { read } = yield* Database;
  const own = yield* Currencies.standard;
  const currencies = yield* Currencies.list;
  const members = yield* read.query.customers.findMany({
    where: { groupId: { isNotNull: true } },
    columns: { id: true, groupId: true },
  });
  const changes = yield* foresee(Array.map(members, Struct.get("id")), null);
  const saved = HashMap.fromIterable(
    Array.flatMap(changes, ({ after, before, id }) =>
      Array.map(
        Array.filter(currencies, ({ code }) => code === after.currency.code),
        (currency) => [id, convert(Amount.subtract(after.amount, before.amount), currency, own)] as const,
      ),
    ),
  );
  const groups = Array.dedupe(Array.flatMap(members, ({ groupId }) => Array.fromNullishOr(groupId)));
  return Array.map(groups, (group): GroupSaving => ({
    id: group,
    monthly: {
      amount: Amount.sumAll(
        Array.flatMap(members, ({ groupId, id }) => (groupId === group ? Option.toArray(HashMap.get(saved, id)) : [])),
      ),
      currency: Struct.pick(own, ["code", "decimals"]),
    },
  }));
}).pipe(Effect.withSpan("Regrouping.savings"));
