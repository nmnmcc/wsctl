/** What plugins have decided, as staff read it, and which of them decide what. */
import { and, count, eq, gte, type RelationsFilter, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Option, Result, Struct } from "effect";

import {
  type DecidedKind,
  type DecidingView,
  decisionDays,
  type DecisionFilter,
  DecisionPoint,
  type DecisionView,
} from "#domain/Decisions";
import { DomainId, InvoiceId, OrderId, ServiceId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";

import { Database } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import type { relations } from "./database/relations.ts";
import * as tables from "./database/schema/index.ts";
import { after, given } from "./database/Search.ts";
import * as Modules from "./Modules.ts";
import { Office } from "./Operation.ts";
import { Registry } from "./plugins/Registry.ts";
import { ofName, ofService, serviceName } from "./Reference.ts";
import * as Search from "./Search.ts";

type Filter = RelationsFilter<typeof relations.decisions, typeof relations>;

const inView = {
  columns: { id: true, by: true, reason: true, decision: true, createdAt: true },
  with: {
    customer: ofName,
    money: { columns: { code: true, decimals: true } },
    order: { columns: { id: true, number: true } },
    invoice: { columns: { id: true, number: true } },
    service: ofService,
    domain: { columns: { id: true, name: true } },
  },
  orderBy: { id: "desc" },
} as const;

/** What was decided: `decision` is a union, whose tag says about what it is. */
const pointOf = ({ decision }: typeof tables.decisions) => sql<DecisionPoint>`${decision} ->> '_tag'`;

const found = Effect.fnUntraced(function* (where: Filter, limit?: number) {
  const { read } = yield* Database;
  const rows = yield* read.query.decisions.findMany({ ...inView, where, ...(limit === undefined ? {} : { limit }) });
  return Array.map(rows, ({ money: currency, service, ...row }): DecisionView => ({
    ...row,
    currency,
    service: service === null ? null : serviceName(service),
  }));
});

export const list = Effect.fn("DecisionList.list")(function* (filter: DecisionFilter) {
  const { before, by, point } = filter;
  const entries = yield* found(
    {
      id: after(before),
      RAW: (row) =>
        given(
          and(
            narrowed(by, (one) => eq(row.by, one)),
            narrowed(point, (one) => eq(pointOf(row), one)),
          ),
        ),
    },
    oneMore(filter),
  );
  return pageOf(entries, filter);
});

/** What was decided about each kind of record. An invoice has what was decided about its order. */
const about: { readonly [Kind in DecidedKind]: (id: string) => Filter } = {
  Order: (id) => ({ orderId: OrderId.make(id) }),
  Invoice: (id) => ({ OR: [{ invoiceId: InvoiceId.make(id) }, { order: { invoiceId: InvoiceId.make(id) } }] }),
  Service: (id) => ({ serviceId: ServiceId.make(id) }),
  Domain: (id) => ({ domainId: DomainId.make(id) }),
};

/** What was decided about one record, for whoever may see it. */
export const ofRecord = Effect.fn("DecisionList.ofRecord")(function* (kind: DecidedKind, id: string) {
  yield* Search.record(kind, id);
  return yield* found(about[kind](id));
});

/** Which plugins decide what, in the order in which they are asked, and how often each has lately. */
export const points = Effect.gen(function* () {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const { decider: modules } = yield* Registry;
  const { decisions } = tables;
  const point = pointOf(decisions);
  const enabled = yield* Modules.offeredOf("decider", modules.values());
  const lately = yield* read
    .select({ by: decisions.by, point, count: count() })
    .from(decisions)
    .where(gte(decisions.createdAt, DateTime.subtract(now, { days: decisionDays })))
    .groupBy(decisions.by, point);
  return Array.map(DecisionPoint.literals, (one): DecidingView => ({
    point: one,
    modules: Array.filterMap(modules.values(), ({ label, name, nature }) =>
      Array.contains(nature.decides, one)
        ? Result.succeed({
            name,
            label,
            enabled: Array.contains(enabled, name),
            count: Option.match(
              Array.findFirst(lately, (some) => some.by === name && some.point === one),
              { onNone: () => 0, onSome: Struct.get("count") },
            ),
          })
        : Result.failVoid,
    ),
  }));
}).pipe(Effect.withSpan("DecisionList.points"));
