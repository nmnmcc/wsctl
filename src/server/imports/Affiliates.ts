/** Those who bring customers, with what was agreed with them and what the other system still owes them. */
import { Array, Effect, Option, Result } from "effect";

import * as Amount from "#domain/Amount";
import type { Charge } from "#domain/Charge";
import { AffiliateId } from "#domain/Ids";
import { OwnAmount } from "#domain/OwnAmount";

import * as Currencies from "../Currencies.ts";
import { Database } from "../database/Database.ts";
import type * as tables from "../database/schema/index.ts";
import { Office } from "../Operation.ts";
import type { Ground } from "./Ground.ts";
import { all, candidates, finder, judging, noonOf, pass, repeats, unless, wherePossible } from "./Passing.ts";
import { type Customers, priceIn } from "./People.ts";
import { readIn, type Tables } from "./Reading.ts";

type NewAffiliate = Omit<typeof tables.affiliates.$inferInsert, "code"> & { readonly id: AffiliateId };
type Agreed = Omit<typeof tables.affiliateTerms.$inferInsert, "affiliateId">;

export const affiliates = Effect.fn("Affiliates.affiliates")(function* (
  ground: Ground,
  files: Tables,
  owners: Customers,
) {
  const { now, settings, today } = yield* Office;
  const { read } = yield* Database;
  const rows = readIn(files.affiliates);
  const here = yield* read.query.affiliates.findMany({ columns: { id: true, code: true, customerId: true } });
  const codes = new Set(Array.map(here, ({ code }) => code));
  const members = new Set<string>(Array.map(here, ({ customerId }) => customerId));
  const isCodeRepeated = repeats(rows, ({ code = null }) => code);
  const isRepeated = repeats(rows, ({ customer }) => customer);
  const own = yield* Currencies.standard;

  const given = yield* candidates(ground, "affiliates", files.affiliates, ({ joinedOn = today }) => joinedOn);
  const passed = pass("affiliates", given, (record, { recordId, row }) => {
    const line = judging("affiliates", row.line);
    const { commissionAmount, commissionRate, customer, earned, joinedOn, recurring } = record;
    const code = wherePossible("code", record.code, (text) =>
      Option.liftPredicate(text, (one) => !codes.has(one) && !isCodeRepeated(record)),
    );
    return Result.gen(function* () {
      const owner = yield* line.must("customer", owners.find(customer));
      const found = yield* all({
        carried: earned === undefined ? Result.succeed(Amount.zero) : priceIn(line, owner.decimals)("earned", earned),
        fixed:
          commissionAmount === undefined
            ? Result.succeed(null)
            : priceIn(line, own.decimals)("commissionAmount", commissionAmount),
        isOne: unless(commissionAmount !== undefined && commissionRate !== undefined, () =>
          line.problem("commissionAmount", { _tag: "Field", problem: { _tag: "Unknown" } }),
        ),
        isOnce: unless(isRepeated(record), () => line.problem("customer", { _tag: "Twice", value: customer })),
        isFree: unless(members.has(owner.id), () => line.problem("customer", { _tag: "Taken", value: customer })),
      });
      const commission: Charge | null =
        commissionRate !== undefined
          ? { _tag: "Share", rate: commissionRate }
          : found.fixed === null
            ? null
            : { _tag: "Fixed", amount: OwnAmount.make(found.fixed) };
      const affiliate: NewAffiliate = {
        id: AffiliateId.make(recordId),
        customerId: owner.id,
        carried: found.carried,
        createdAt: joinedOn === undefined ? now : noonOf(joinedOn),
      };
      const agreed: Agreed | null =
        commission === null
          ? null
          : { startsOn: joinedOn ?? today, commission, recurring: recurring ?? settings.commissionRenews };
      return {
        value: { affiliate, code: code.value, agreed },
        remarks: [
          ...code.remarks,
          // Without a commission of their own, renewals bring them what they bring all others.
          ...(commission === null && recurring !== undefined
            ? [{ _tag: "LeftOut" as const, column: "recurring" }]
            : []),
        ],
      };
    });
  });
  const known = new Set<string>(Array.map(here, ({ id }) => id));
  return {
    ...passed,
    find: finder(
      ground,
      "affiliates",
      passed,
      ({ affiliate }) => affiliate.id,
      ({ recordId }) => (known.has(recordId) ? AffiliateId.make(recordId) : undefined),
    ),
  };
});
export type Affiliates = Effect.Success<ReturnType<typeof affiliates>>;
