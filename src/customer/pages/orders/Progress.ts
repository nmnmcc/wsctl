/** What has to happen before something that was ordered is there, and who does that. */
import { Array, Equal, HashSet, Option } from "effect";
import type { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { Notice, Status } from "#components/Show";
import { Stages } from "#components/Stages";
import { InvoiceBadge, WaitingBadge } from "#components/Status";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import type { CalendarDate } from "#domain/CalendarDate";
import type { OrderView } from "#domain/Orders";
import type { DomainDirection } from "#domain/Store";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

/** An order as it stands, as far as whoever looks may see it. */
type Placed = Pick<OrderView, "invoice" | "number" | "status" | "total"> | null;

export const stageOf = (order: Placed): "payment" | "review" | "setup" =>
  order === null || order.status !== "pending" ? "setup" : order.invoice?.status === "unpaid" ? "payment" : "review";

/** One of several addresses is enough, and name servers have to be the same, in whatever order. */
const isMet = ({ now, target, type }: DomainDirection): boolean =>
  now !== null &&
  (type === "A"
    ? Array.isArrayNonEmpty(Array.intersection(now, target))
    : Equal.equals(HashSet.fromIterable(now), HashSet.fromIterable(target)));

export const Progress = <M>(
  h: Html.H<M>,
  words: Wording,
  { progress: own, services: { list } }: CustomerTexts,
  {
    directions = [],
    isDelayed = false,
    last,
    operator,
    order,
    own: theirs = [],
    waitsUntil,
    what,
  }: {
    readonly order: Placed;
    /** Who does all but the payment. */
    readonly operator: string;
    /** The step after which it is there, in short. */
    readonly last: string;
    /** The same as a task. */
    readonly what: string;
    /** The day on which that begins, if it waits for one. */
    readonly waitsUntil: CalendarDate | null;
    /** What the customer does for it, and how that stands as long as it is not done. */
    readonly own?: ReadonlyArray<{ readonly what: string; readonly open: string | null }>;
    /** Whether the operator has failed at it, and knows that. */
    readonly isDelayed?: boolean;
    /** What has to change where they have their domain. The name servers or the address will do. */
    readonly directions?: ReadonlyArray<DomainDirection>;
  },
) => {
  const { format, messages } = words;
  const stage = stageOf(order);
  const invoice = order?.invoice ?? null;
  const waiting = () => Status(h, "quiet", own.waiting);
  const underWay = () => Status(h, "warn", own.underWay);
  const done = () => Status(h, "good", own.done);
  const elsewhere = () => Status(h, "warn", messages.vocabulary.leading.elsewhere);
  const unknown = () => Status(h, "quiet", messages.vocabulary.leading.unknown);
  const tasks = [
    ...(order === null || invoice === null
      ? []
      : [
          {
            key: "payment",
            what: own.payment(format.money(order.total)),
            by: messages.vocabulary.actorKind.customer,
            state: () => InvoiceBadge(h, words, invoice),
          },
        ]),
    ...(order === null
      ? []
      : [
          {
            key: "review",
            what: own.review(order.number),
            by: operator,
            state: stage === "payment" ? waiting : stage === "review" ? underWay : done,
          },
        ]),
    ...Array.map(theirs, ({ open, what: task }) => ({
      key: task,
      what: task,
      by: messages.vocabulary.actorKind.customer,
      state: open === null ? done : () => Status(h, "warn", open),
    })),
    {
      key: "setup",
      what,
      by: operator,
      state:
        waitsUntil !== null
          ? () => WaitingBadge(h, words, waitsUntil)
          : stage !== "setup" || Array.some(theirs, ({ open }) => open !== null)
            ? waiting
            : isDelayed
              ? () => Status(h, "warn", own.delayed)
              : underWay,
    },
    ...Option.match(Array.last(directions), {
      onNone: () => [],
      onSome: ({ target }) => [
        {
          key: "domain",
          what: own.domain(format.list(target)),
          by: messages.vocabulary.actorKind.customer,
          state: Array.some(directions, isMet)
            ? done
            : Array.every(directions, ({ now }) => now === null)
              ? unknown
              : elsewhere,
        },
      ],
    }),
  ];
  return h.div.class("as-is").children(
    isDelayed && Notice(h, "warn", own.delayedBy(operator)).attr("role", "status"),
    order !== null &&
      Stages(
        h,
        [
          { key: "payment", label: own.steps.payment },
          { key: "review", label: own.steps.review },
          { key: "setup", label: last },
          { key: "done", label: own.steps.done },
        ],
        stage,
      ),
    Part(
      h,
      { title: own.title },
      Table(h, words, {
        rows: tasks,
        key: ({ key }) => key,
        empty: { add: null },
        columns: [
          { name: own.task, cell: (task) => task.what },
          { name: own.by, cell: ({ by }) => by },
          { name: list.status, cell: ({ state }) => state() },
        ],
      }),
    ),
  );
};
