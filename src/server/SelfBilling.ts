/**
 * The invoices that the operator writes in the place of affiliates who have a business, one about each payout. An
 * affiliate agrees to them by naming the number under which tax authorities know them. What they are paid is net then,
 * and the taxes that they charge come on top, as the operator gets these back.
 *
 * There are none while a national system for invoices is in use. It would have to be told of each in the name of the
 * affiliate, which no plugin can do, and what it does not know of is no invoice there.
 */
import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { addressIn, type Whereabouts } from "#domain/Address";
import { dueWith, type SelfBilling, type SelfBillingChoice } from "#domain/Affiliates";
import type { Amount } from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { PayoutId } from "#domain/Ids";
import * as Tax from "#domain/Tax";

import * as Clearances from "./Clearances.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Electronic from "./Electronic.ts";
import * as Issuing from "./Issuing.ts";
import * as Ledger from "./Ledger.ts";
import * as Numbers from "./Numbers.ts";
import { Account, asked, auditAccount, Office } from "./Operation.ts";
import * as Taxes from "./Taxes.ts";

type Affiliate = typeof tables.affiliates.$inferSelect;

/** Whether affiliates who agree to them get such invoices. */
export const areWritten = Effect.gen(function* () {
  const { settings } = yield* Office;
  return settings.affiliatesBilled && Option.isNone(yield* Clearances.nationalOf(settings));
});

/** An affiliate, and where they are. */
interface Supplier {
  readonly billing: SelfBilling | null;
  readonly address: Pick<Whereabouts, "country"> | null;
}

/** The taxes that come on top of what affiliates are paid, or nothing for those who get no invoices about it. */
export const taxing = Effect.gen(function* () {
  const isWritten = yield* areWritten;
  const { ofSupplier } = yield* Taxes.now;
  return ({ address, billing }: Supplier): Tax.Policy | null =>
    !isWritten || billing === null || address === null
      ? null
      : ofSupplier({ country: address.country, isTaxed: billing.isTaxed });
});

/** What an affiliate gets for an amount of commission, with the taxes that they charge. */
export const dueFor = Effect.map(
  taxing,
  (taxesOf) => (supplier: Supplier, amount: Amount) => dueWith(taxesOf(supplier), amount),
);

/** The days on which the commission was earned that a payout of today is about: those since the one before. */
const daysOf = Effect.fnUntraced(function* (affiliate: Affiliate, payoutId: PayoutId) {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const last = yield* read.query.payouts.findFirst({
    where: { affiliateId: affiliate.id, id: { ne: payoutId } },
    columns: { paidOn: true },
    orderBy: { paidOn: "desc" },
  });
  const start =
    last === undefined
      ? CalendarDate.ofInstant(DateTime.setZone(affiliate.createdAt, settings.timeZone))
      : CalendarDate.addDays(last.paidOn, 1);
  return { start: CalendarDate.min(start, today), end: today };
});

/**
 * Writes the invoice about a payout of the affiliate of the account, if they get one. Answers whether they do, and what
 * they are paid with the taxes that they charge.
 */
export const issue = Effect.fn("SelfBilling.issue")(function* (
  affiliate: Affiliate,
  payoutId: PayoutId,
  amount: Amount,
) {
  const writer = yield* Writer;
  const { settings, today } = yield* Office;
  const { customer } = yield* Account;
  const { billing } = affiliate;
  if (billing === null || !(yield* areWritten)) return { isBilled: false, total: amount };
  const { address, company, language, name } = customer;
  if (addressIn(address) === null || address === null) return yield* Ledger.refuse("supplier_without_address");
  const { ofSupplier } = yield* Taxes.now;
  const taxes = ofSupplier({ country: address.country, isTaxed: billing.isTaxed });
  const totals = Tax.compute(taxes, [{ amount, taxable: true, taxClassId: null, tax: null }]);
  const days = yield* daysOf(affiliate, payoutId);
  const number = yield* Numbers.take("self_billing");
  const supplier = { address, company, name, taxId: billing.taxNumber };
  yield* writer.insert(tables.selfBillings).values({
    payoutId,
    number,
    issuedOn: today,
    startsOn: days.start,
    endsOn: days.end,
    language,
    supplier: Issuing.buyerOf(supplier),
    recipient: Issuing.sellerOf(settings, language),
    charges: totals.charges,
    reverseCharge: taxes.reverseCharge,
    electronic: yield* Electronic.ofSelfBilling({ payoutId, number, supplier, taxes, totals, days }),
  });
  return { isBilled: true, total: totals.total };
});

/** Has the affiliate of the account get such invoices from now on, or none any more. */
export const choose = Effect.fn("SelfBilling.choose")(function* ({ billing }: SelfBillingChoice) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { affiliates } = tables;
  const { billing: before, id } = yield* asked(
    writer.query.affiliates.findFirst({ where: { customerId: customer.id }, columns: { id: true, billing: true } }),
  );
  if (billing !== null && !(yield* areWritten)) return yield* Ledger.refuse("self_billing_disabled");
  if (billing !== null && addressIn(customer.address) === null) return yield* Ledger.refuse("supplier_without_address");
  if (billing === null && before === null) return undefined;
  yield* writer.update(affiliates).set({ billing }).where(eq(affiliates.id, id));
  return yield* auditAccount(
    billing === null ? { _tag: "SelfBillingEnded" } : { _tag: "SelfBillingAgreed", ...billing },
  );
});
