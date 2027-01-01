/**
 * What goes by its name wherever it is: currencies, groups of customers, departments and statuses of tickets, and
 * extensions with what their domains cost. What is here under a name already stays as it is.
 */
import { Array, Effect, Record, Result, Struct } from "effect";

import type { ExtensionInput } from "#domain/Extensions";
import type { ImportFault } from "#domain/Imports";
import { usualDecimals } from "#domain/Money";
import * as Rate from "#domain/Rate";
import { noTargets } from "#domain/ReplyTimes";
import { GroupTerms } from "#domain/Terms";

import * as Accounts from "../Accounts.ts";
import * as Currencies from "../Currencies.ts";
import * as Extensions from "../Extensions.ts";
import { Office } from "../Operation.ts";
import { everyCurrency } from "../Places.ts";
import * as Support from "../Support.ts";
import * as TicketStatuses from "../TicketStatuses.ts";
import type { Catalog } from "./Ground.ts";
import { all, type Fit, judgeParts, judging, partsIn, passNamed, unless, withoutWhole } from "./Passing.ts";
import { priceIn } from "./People.ts";
import { readIn, type Tables } from "./Reading.ts";

const plain = <A>(value: A): Fit<A> => ({ value, remarks: [] });

/** The currencies, with what they are worth in the one in which the operator thinks here. */
const currencies = Effect.fn("Names.currencies")(function* ({ currency }: Catalog, files: Tables) {
  const own = yield* Currencies.standard;
  const worth = Array.findFirst(readIn(files.currencies), ({ code }) => code === own.code);
  const passed = passNamed(
    "currencies",
    files.currencies,
    ({ code }) => Result.isSuccess(currency(code)),
    ({ code, rate }, { line }) => {
      const { must, problem } = judging("currencies", line);
      return Result.map(
        all({
          isKnown: unless(!Array.contains(everyCurrency, code), () =>
            problem("code", { _tag: "Rule", rule: "currency_unknown" }),
          ),
          rate: Result.filterOrFail(
            must(
              "rate",
              Result.map(
                Result.fromOption(worth, (): ImportFault => ({ _tag: "NoRecord", kind: "currencies", id: own.code })),
                (standard) => Number(rate) / Number(standard.rate),
              ),
            ),
            (found) => Number.isFinite(found) && found > 0,
            () => [problem("rate", { _tag: "Field", problem: { _tag: "NotPositive" }, value: rate })],
          ),
        }),
        (found) => plain({ code, decimals: usualDecimals(code), rate: found.rate }),
      );
    },
  );
  yield* Effect.forEach(passed.coming, Currencies.add, { discard: true });
  return passed.entries;
});

const groups = Effect.fn("Names.groups")(function* ({ group }: Catalog, files: Tables) {
  const passed = passNamed(
    "groups",
    files.groups,
    ({ name }) => Result.isSuccess(group(name)),
    (record) =>
      Result.succeed(
        plain({
          name: record.name,
          discount: record.discount ?? Rate.zero,
          hourlyRate: null,
          ...Record.map(GroupTerms.fields, (_, term) => record[term] ?? false),
        }),
      ),
  );
  yield* Effect.forEach(passed.coming, Accounts.addGroup, { discard: true });
  return passed.entries;
});

/** The departments. The mail address of each is still that of the other system, so staff give it one here. */
const departments = Effect.fn("Names.departments")(function* ({ department }: Catalog, files: Tables) {
  const { settings } = yield* Office;
  const passed = passNamed(
    "departments",
    files.departments,
    ({ name }) => Result.isSuccess(department(name)),
    ({ name, offered }) =>
      Result.succeed(
        plain({
          name: { [settings.language]: name },
          description: {},
          email: null,
          aliases: [],
          customersOnly: false,
          opensByMail: true,
          hidden: offered !== true,
          confirms: true,
          closedBy: "requester" as const,
          asksOpinion: false,
          targets: noTargets,
          closesAfter: null,
        }),
      ),
  );
  yield* Effect.forEach(passed.coming, Support.addDepartment, { discard: true });
  return passed.entries;
});

const statuses = Effect.fn("Names.statuses")(function* ({ status }: Catalog, files: Tables) {
  const { settings } = yield* Office;
  const passed = passNamed(
    "statuses",
    files.statuses,
    ({ name }) => Result.isSuccess(status(name)),
    ({ meaning, name }) =>
      Result.succeed(
        plain({ name: { [settings.language]: name }, hue: null, meaning: meaning ?? ("waiting" as const) }),
      ),
  );
  yield* Effect.forEach(passed.coming, TicketStatuses.add, { discard: true });
  return passed.entries;
});

/** What others name by its name. */
export const names = Effect.fn("Names.names")(function* (catalog: Catalog, files: Tables) {
  return [
    ...(yield* currencies(catalog, files)),
    ...(yield* groups(catalog, files)),
    ...(yield* departments(catalog, files)),
    ...(yield* statuses(catalog, files)),
  ];
});

/** The extensions. What nobody tells of them, such as how long their names can be, is as usual. */
export const extensions = Effect.fn("Names.extensions")(function* (catalog: Catalog, files: Tables) {
  const own = yield* Currencies.standard;
  const terms = partsIn("terms", "extensions", files.terms);
  const fees = partsIn("fees", "extensions", files.fees);
  const isHere = (name: string) => Result.isSuccess(catalog.extension(name));

  /** Whom the prices of a line are for, with what reads them. */
  const payerOf = (record: { readonly currency?: string; readonly group?: string }, line: ReturnType<typeof judging>) =>
    Result.map(
      all({
        currency: line.must("currency", catalog.currency(record.currency ?? own.code)),
        group: line.may("group", record.group, catalog.group),
      }),
      ({ currency: { code, decimals }, group }) => {
        const price = priceIn(line, decimals);
        return {
          whose: { currency: code, groupId: group?.id ?? null },
          called: Array.join([code, ...(group === null ? [] : [group.name])], " "),
          /** What has no price is not offered. */
          price: (column: string, text: string | undefined) =>
            text === undefined ? Result.succeed(null) : price(column, text),
        };
      },
    );

  const passed = passNamed(
    "extensions",
    files.extensions,
    ({ name }) => isHere(name),
    (record, { cells, line }) => {
      const id = cells["name"] ?? "";
      return Result.map(
        all({
          registrar: judging("extensions", line).may("registrar", record.registrar, catalog.registrar),
          prices: judgeParts(
            terms,
            id,
            "term",
            (term, about) =>
              Result.flatMap(payerOf(term, about), ({ called, price, whose }) =>
                Result.map(
                  all({
                    register: price("register", term.register),
                    transfer: price("transfer", term.transfer),
                    renew: price("renew", term.renew),
                  }),
                  (prices) => ({
                    called: `${term.term} ${called}`,
                    value: { ...whose, years: term.term, ...prices },
                  }),
                ),
              ),
            Struct.get("called"),
          ),
          fees: judgeParts(
            fees,
            id,
            "currency",
            (fee, about) =>
              Result.flatMap(payerOf(fee, about), ({ called, price, whose }) =>
                Result.map(
                  all({
                    idProtection: price("idProtection", fee.idProtection),
                    records: price("records", fee.records),
                    forwards: price("forwards", fee.forwards),
                    grace: price("grace", fee.grace),
                    redemption: price("redemption", fee.redemption),
                  }),
                  (sums) => ({ called, value: { ...whose, ...sums } }),
                ),
              ),
            Struct.get("called"),
          ),
        }),
        (found): Fit<{ readonly input: ExtensionInput; readonly isOnSale: boolean }> => ({
          value: {
            input: {
              extension: record.name,
              registrar: found.registrar,
              ordersTo: null,
              authCodeRequired: record.authCode ?? true,
              acceptanceRequired: false,
              label: record.label ?? null,
              categories: [],
              taxClassId: null,
              graceDays: record.graceDays ?? null,
              redemptionDays: record.redemptionDays ?? null,
              renewDaysBefore: null,
              shortest: 1,
              longest: 63,
              letters: null,
              lookup: null,
              nameservers: [],
              cost: null,
              prices: Array.map(found.prices, Struct.get("value")),
              fees: Array.map(found.fees, Struct.get("value")),
            },
            isOnSale: record.onSale ?? false,
          },
          remarks: Array.isReadonlyArrayEmpty(found.prices) ? [{ _tag: "Unpriced" }] : [],
        }),
      );
    },
  );
  yield* Effect.forEach(passed.coming, ({ input }) => Extensions.add(input), { discard: true });
  const unseen = Array.flatMap(passed.coming, ({ input, isOnSale }) => (isOnSale ? [] : [input.extension]));
  if (Array.isReadonlyArrayNonEmpty(unseen)) yield* Extensions.change({ extensions: unseen, isOnSale: false });
  return [...passed.entries, ...withoutWhole("extensions", isHere, files.extensions, [terms, fees])];
});
