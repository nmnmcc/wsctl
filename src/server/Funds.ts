/**
 * What registrars hold for the operator. Without money there no domain is registered or renewed, so it is read whenever a
 * registrar is tested, which is once a day, and compared with what the next renewals cost.
 */
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { Array, BigDecimal, Effect, Option, pipe, Record, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { Cost } from "#domain/Costs";
import { soonDays } from "#domain/Domains";
import { mostNamed, type RegistrarFunds } from "#domain/Funds";
import type { RegistrarName } from "#domain/Modules";
import { type Money, usualDecimals } from "#domain/Money";
import { grants } from "#domain/Permission";

import * as ConnectionTests from "./ConnectionTests.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Modules from "./Modules.ts";
import { Office, operation } from "./Operation.ts";
import { abilitiesOf } from "./plugins/Registry.ts";
import { offered } from "./Registrars.ts";
import { self } from "./Staff.ts";

const { domains, registrarBalances, registrarCosts, tlds } = tables;

const moneyBy =
  (round: (units: BigDecimal.BigDecimal) => BigDecimal.BigDecimal) =>
  ({ amount, currency: code }: Cost): Money => {
    const decimals = usualDecimals(code);
    const units = BigDecimal.multiply(amount, BigDecimal.make(1n, -decimals));
    return { amount: Amount.Amount.make(BigDecimal.toNumberUnsafe(round(units))), currency: { code, decimals } };
  };

/** What is to be paid is never told as less than it is, and what is there never as more. */
const asked = moneyBy((units) => BigDecimal.ceil(units));
const held = moneyBy((units) => BigDecimal.floor(units));

/** Asks a registrar what is left there, if it tells that, and keeps it. */
export const read = Effect.fn("Funds.read")(function* (name: RegistrarName) {
  if (!Array.contains((yield* abilitiesOf(name)) ?? [], "balance")) return;
  const registrar = yield* Modules.registrar(name);
  const ask = yield* offered(registrar.balance);
  const balance = yield* ConnectionTests.step(
    "balance",
    ask.pipe(Modules.logged(name, "balance", "", Modules.nothing)),
    (left) => ({ _tag: "Money", money: held(left) }),
  );
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { now: readAt } = yield* Office;
      yield* writer
        .insert(registrarBalances)
        .values({ registrar: name, balance, readAt })
        .onConflictDoUpdate({ target: registrarBalances.registrar, set: { balance, readAt } });
    }),
  );
});

/** The domains at a registrar that expire soon, the next ones first, with what their renewals cost there. */
const expiringAt = Effect.fnUntraced(function* (registrar: RegistrarName) {
  const { read: from } = yield* Database;
  const { today } = yield* Office;
  const found = yield* from
    .select({
      ...Struct.pick(domains, ["id", "name", "expiresOn", "autoRenew", "years", "premium"]),
      costs: registrarCosts.costs,
    })
    .from(domains)
    .leftJoin(
      registrarCosts,
      and(eq(registrarCosts.registrar, domains.registrar), eq(registrarCosts.tld, domains.extension)),
    )
    .where(
      and(
        eq(domains.registrar, registrar),
        eq(domains.status, "active"),
        gte(domains.expiresOn, today),
        lte(domains.expiresOn, CalendarDate.addDays(today, soonDays)),
      ),
    )
    .orderBy(asc(domains.expiresOn), asc(domains.name));
  return Array.flatMap(found, ({ costs, expiresOn, premium, years, ...domain }) => {
    if (expiresOn === null) return [];
    const yearly = premium?.renew ?? costs?.renew ?? null;
    const cost =
      yearly === null
        ? null
        : asked({ ...yearly, amount: BigDecimal.multiply(yearly.amount, BigDecimal.fromNumberUnsafe(years)) });
    return [{ ...domain, expiresOn, cost }];
  });
});

type Expiring = Effect.Success<ReturnType<typeof expiringAt>>;

/** What the renewals come to that happen by themselves, in each currency. */
const renewalsOf = (all: Expiring): ReadonlyArray<Money> =>
  pipe(
    Array.flatMap(all, ({ autoRenew, cost }) => (autoRenew && cost !== null ? [cost] : [])),
    Array.groupBy(({ currency }) => currency.code),
    Record.values,
    Array.map((costs) => ({
      currency: Array.headNonEmpty(costs).currency,
      amount: Amount.sumAll(Array.map(costs, Struct.get("amount"))),
    })),
  );

const extensionsAt = Effect.fnUntraced(function* (registrar: RegistrarName) {
  const { read: from } = yield* Database;
  const found = yield* from
    .select({ extension: tlds.tld, costs: registrarCosts.costs })
    .from(tlds)
    .leftJoin(registrarCosts, and(eq(registrarCosts.registrar, tlds.registrar), eq(registrarCosts.tld, tlds.tld)))
    .where(eq(tlds.registrar, registrar))
    .orderBy(asc(tlds.tld));
  return {
    count: found.length,
    first: Array.map(Array.take(found, mostNamed), ({ costs, extension }) => ({
      extension,
      cost: Option.getOrNull(Option.map(Option.fromNullishOr(costs?.renew), asked)),
    })),
  };
});

const balanceAt = Effect.fnUntraced(function* (registrar: RegistrarName) {
  const { read: from } = yield* Database;
  const kept = yield* from.query.registrarBalances.findFirst({ where: { registrar } });
  return kept === undefined ? null : { ...held(kept.balance), readAt: kept.readAt };
});

/** What a registrar holds, and what is to be paid from it, as far as whoever asks may see that. */
export const view = Effect.fn("Funds.view")(function* (name: RegistrarName) {
  const { permissions } = yield* self;
  const all = yield* expiringAt(name);
  return {
    balance: yield* balanceAt(name),
    renewals: renewalsOf(all),
    unknown: Array.countBy(all, ({ autoRenew, cost }) => autoRenew && cost === null),
    domains: grants(permissions, "services")
      ? {
          count: all.length,
          first: Array.map(Array.take(all, mostNamed), Struct.pick(["id", "name", "expiresOn", "autoRenew", "cost"])),
        }
      : null,
    extensions: grants(permissions, "catalog") ? yield* extensionsAt(name) : null,
  } satisfies RegistrarFunds;
});

/** The registrars in use where less is left than the next renewals cost. Nothing if none tells what is left. */
export const short = Effect.gen(function* () {
  const told = yield* Effect.forEach(yield* Modules.registrarsInUse, (registrar) =>
    Effect.map(balanceAt(registrar), (balance) => (balance === null ? [] : [{ registrar, balance }])),
  );
  const holding = Array.flatten(told);
  if (Array.isReadonlyArrayEmpty(holding)) return null;
  const lacking = yield* Effect.filter(holding, ({ balance, registrar }) =>
    Effect.map(expiringAt(registrar), (all) =>
      Array.some(
        renewalsOf(all),
        ({ amount, currency }) => currency.code === balance.currency.code && amount > balance.amount,
      ),
    ),
  );
  return Array.map(lacking, Struct.get("registrar"));
}).pipe(Effect.withSpan("Funds.short"));
