/**
 * What customers have left to be charged with in the other system. What a payment provider has kept there it still has, and
 * it is asked about that once everything is written, since nobody waits for thousands of its answers. The mandates for
 * debits that the operator collects through their own bank are all in the files.
 */
import { max } from "drizzle-orm";
import { Array, Effect, Option, pipe, Record, Redacted, Result, Struct } from "effect";

import { needsAddress } from "#domain/Debits";
import { type CustomerId, MandateId, PayMethodId } from "#domain/Ids";
import type { ImportFault } from "#domain/Imports";
import type { GatewayName } from "#domain/Modules";

import { Database } from "../database/Database.ts";
import * as tables from "../database/schema/index.ts";
import { endingOf } from "../Mandates.ts";
import * as Modules from "../Modules.ts";
import type { Opened } from "../modules/Gateway.ts";
import { type Ground, oneOf } from "./Ground.ts";
import { all, candidates, type Judged, judging, noonOf, pass, repeats, unless } from "./Passing.ts";
import { addressOf, type Customers } from "./People.ts";
import { readIn, type Tables } from "./Reading.ts";

/** A payment provider that is in use here. */
interface Way {
  readonly gateway: GatewayName;
  readonly opened: Opened;
}

/** What each payment provider can do that the files name. One that is not in use here can charge nobody. */
const openedFor = Effect.fnUntraced(function* ({ catalog }: Ground, files: Tables) {
  const names = Array.dedupe(Array.map([...readIn(files.methods), ...readIn(files.mandates)], Struct.get("gateway")));
  const found = yield* Effect.forEach(names, (name) =>
    Effect.fromResult(catalog.gateway(name)).pipe(
      Effect.flatMap((gateway) =>
        Modules.gateway(gateway).pipe(
          Effect.mapBoth({
            onFailure: (error): ImportFault => ({
              _tag: "Rule",
              rule: error._tag === "Refused" ? error.rule : "module_unavailable",
            }),
            onSuccess: (opened): Way => ({ gateway, opened }),
          }),
        ),
      ),
      Effect.result,
      Effect.map((opened) => [name, opened] as const),
    ),
  );
  const ways = new Map(found);
  return (name: string) =>
    Option.getOrElse(Option.fromNullishOr(ways.get(name)), () =>
      Result.fail<ImportFault>({ _tag: "Unassigned", value: name }),
    );
});

/** What a way to pay has that it needs for this, such as the ability to say what it has kept. */
const having = <A>(
  { must }: Pick<ReturnType<typeof judging>, "must">,
  way: Result.Result<Way, ImportFault>,
  partOf: (way: Way) => A | undefined,
): Judged<A> =>
  must(
    "gateway",
    Result.flatMap(way, (found) => Result.fromNullishOr(partOf(found), (): ImportFault => ({ _tag: "NotKept" }))),
  );

/** In which turn the first one that comes is charged, for the accounts that have some here already. */
const placesAfter = Effect.fnUntraced(function* (accounts: Ground["customers"]) {
  const { read } = yield* Database;
  const { payMethods } = tables;
  const found = yield* read
    .select({ id: payMethods.customerId, last: max(payMethods.position) })
    .from(payMethods)
    .where(oneOf(payMethods.customerId, accounts.keys(), "uuid"))
    .groupBy(payMethods.customerId);
  return new Map(Array.map(found, ({ id, last }) => [id, (last ?? -1) + 1] as const));
});

/** The payment methods of an import, in the order in which those of one customer are charged. */
export const methods = Effect.fn("Methods.methods")(function* (ground: Ground, files: Tables, owners: Customers) {
  const wayOf = yield* openedFor(ground, files);
  const kept = pass(
    "methods",
    yield* candidates(ground, "methods", files.methods, () => ""),
    (record, { recordId, row }) => {
      const line = judging("methods", row.line);
      return Result.map(
        all({
          owner: line.must("customer", owners.find(record.customer)),
          gateway: having(line, wayOf(record.gateway), ({ gateway, opened }) =>
            opened.adopt === undefined ? undefined : gateway,
          ),
        }),
        ({ gateway, owner }) => ({
          value: { id: PayMethodId.make(recordId), customerId: owner.id, gateway, names: record.token },
          remarks: [],
        }),
      );
    },
  );

  const references = Array.map(readIn(files.mandates), Struct.get("reference"));
  const { mandates: table } = tables;
  const { read } = yield* Database;
  const here = new Set(
    Array.map(
      yield* read.select({ reference: table.reference }).from(table).where(oneOf(table.reference, references)),
      Struct.get("reference"),
    ),
  );
  const isRepeated = repeats(readIn(files.mandates), Struct.get("reference"));
  const mandates = pass(
    "mandates",
    yield* candidates(ground, "mandates", files.mandates, () => ""),
    (record, { recordId, row }) => {
      const line = judging("mandates", row.line);
      const { holder, lastUsedOn = null, reference, signedOn } = record;
      const address = addressOf(record);
      const number = Redacted.value(record.number);
      return pipe(
        all({
          owner: line.must("customer", owners.find(record.customer)),
          way: having(line, wayOf(record.gateway), ({ gateway, opened }) =>
            "debits" in opened ? { gateway, creditor: opened.debits.creditor } : undefined,
          ),
          isOnce: unless(isRepeated(record), () => line.problem("reference", { _tag: "Twice", value: reference })),
          isFree: unless(here.has(reference), () => line.problem("reference", { _tag: "Taken", value: reference })),
        }),
        Result.filterOrFail(
          ({ way }) => address.value !== null || !(needsAddress(number) || needsAddress(way.creditor.number)),
          () => [line.problem("address1", { _tag: "Field", problem: { _tag: "Misshapen", shape: "address_needed" } })],
        ),
        Result.map(({ owner, way }) => ({
          value: {
            id: MandateId.make(recordId),
            customerId: owner.id,
            ...way,
            reference,
            holder,
            number: record.number,
            ending: endingOf(number),
            address: address.value,
            signedAt: noonOf(signedOn),
            language: owner.language,
            lastUsedOn,
          },
          remarks: address.remarks,
        })),
      );
    },
  );
  const after = yield* placesAfter(ground.customers);
  return {
    methods: kept,
    mandates,
    /** Gives each of them its turn among those of its customer. */
    inTurn: <A extends { readonly customerId: CustomerId }>(
      those: ReadonlyArray<A>,
    ): ReadonlyArray<{ readonly one: A; readonly position: number }> =>
      Array.flatMap(Record.values(Array.groupBy(those, ({ customerId }): string => customerId)), (own) =>
        Array.map(own, (one, index) => ({ one, position: (after.get(one.customerId) ?? 0) + index })),
      ),
  };
});
export type Methods = Effect.Success<ReturnType<typeof methods>>;
