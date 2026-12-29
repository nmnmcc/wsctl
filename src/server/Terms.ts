/** What holds for a customer, whether the account itself says so or its group. */
import { sql } from "drizzle-orm";
import { Effect, Predicate, Record } from "effect";

import * as Rate from "#domain/Rate";
import { type GroupTerm, GroupTerms, holds } from "#domain/Terms";

import { Database } from "./database/Database.ts";
import { customerGroups, type customers } from "./database/schema/index.ts";
import { known } from "./Operation.ts";

type Deciding = "groupId" | GroupTerm;

/** What has to be read of a customer to know it. */
export const ofTerms = { groupId: true, ...Record.map(GroupTerms.fields, () => true as const) } as const;

export const termsOf = Effect.fn("Terms.termsOf")(function* ({
  groupId,
  ...own
}: Pick<typeof customers.$inferSelect, Deciding>) {
  const { read } = yield* Database;
  const group = Predicate.isNull(groupId)
    ? null
    : yield* known(read.query.customerGroups.findFirst({ where: { id: groupId } }));
  return {
    discount: group?.discount ?? Rate.zero,
    ...Record.map(GroupTerms.fields, (_, term) => holds(term, own, group)),
  };
});

type Customer = Pick<typeof customers, Deciding>;

/** Whether a term holds for customers, as a condition of a query. */
export const isAgreed = (term: GroupTerm, customer: Customer) =>
  sql`(${customer[term]} or exists (
    select from ${customerGroups} where ${customerGroups.id} = ${customer.groupId} and ${customerGroups[term]}
  ))`;

/** The customers for whom it does not hold. */
export const without = (term: GroupTerm) => ({ RAW: (customer: Customer) => sql`not ${isAgreed(term, customer)}` });
