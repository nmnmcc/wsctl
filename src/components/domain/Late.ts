/** What a domain goes through after its expiry, as long as it can be renewed, and what that costs then. */
import { Array, Option } from "effect";
import type { Html } from "effect/ui/html";

import type { DomainView, LatePhase } from "#domain/Domains";

import { Part } from "../Record.ts";
import { Table } from "../Table.ts";
import type { Event } from "../Timeline.ts";
import type { Wording } from "../Words.ts";

/** The stage that it is in. There is none before the expiry, and none once it is too late. */
export const phaseOf = ({
  late,
  status,
}: Pick<DomainView, "status"> & { readonly late: ReadonlyArray<LatePhase> }): LatePhase | null =>
  Option.getOrNull(Array.findFirst(late, ({ stage }) => stage === status));

/** When each stage ends, and the domain with the last of them. */
export const endsOf = (
  { messages }: Pick<Wording, "messages">,
  late: ReadonlyArray<LatePhase>,
): ReadonlyArray<Event> => {
  const own = messages.registry.late;
  return [
    ...Array.map(late, ({ stage, until }): Event => [own.stageEnds[stage], until]),
    ...Array.map(Array.takeRight(late, 1), ({ until }): Event => [own.deletion, until]),
  ];
};

export const LatePrices = <M>(
  h: Html.H<M>,
  words: Wording,
  late: ReadonlyArray<LatePhase>,
  { stage: current }: LatePhase,
) => {
  const { format, messages } = words;
  const own = messages.registry.late;
  return Part(
    h,
    { title: own.prices },
    Table(h, words, {
      rows: late,
      key: ({ stage }) => stage,
      current,
      empty: { add: null },
      columns: [
        { name: own.stage, cell: ({ stage }) => own.stages[stage] },
        { name: messages.common.spans.from, cell: ({ from }) => format.day(from) },
        { name: messages.common.spans.until, cell: ({ until }) => format.day(until) },
        { name: own.renewal, cell: ({ renewal }) => format.money(renewal), isNumber: true },
        { name: own.fee, cell: ({ fee }) => format.money(fee), isNumber: true },
        { name: messages.document.total, cell: ({ total }) => format.money(total), isNumber: true },
      ],
    }),
  );
};
