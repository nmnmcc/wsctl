/** What other name servers answer for the records of a domain, before it is led to them. */
import { Array, Schema } from "effect";
import type { AsyncResult } from "effect/reactivity";
import { UiHttpApi, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import { Delegation } from "#domain/Domains";
import { DomainId } from "#domain/Ids";
import { type Compared, isAnswered, recordKey, shortly, valueOf } from "#domain/Zone";

import type { Failure } from "../Failure.ts";
import { Loaded } from "../Loaded.ts";
import { Part } from "../Record.ts";
import { asked as asking } from "../RegistrarClient.ts";
import { Status } from "../Show.ts";
import { Table } from "../Table.ts";
import type { Wording } from "../Words.ts";

export class Compare extends UiHttpApi.QueryService<Compare>()("registrar/CompareRecords", {
  ...asking,
  endpoint: "comparison",
}) {}

const Message = UiSchema.TaggedEnum({ Asked: {} });

/** Asks name servers, and gives what they answer to whatever is inside of it. */
export const Comparing = Html.component({
  name: "Comparing",
  props: Schema.Struct({
    id: DomainId,
    /** Nothing as long as nobody has said which. */
    nameservers: Schema.NullOr(Delegation),
    /** Whether they are asked at once. Nobody asks servers whose names are still being typed. */
    isAtOnce: Schema.Boolean,
  }),
  model: Schema.Struct({
    /** Those that somebody wanted to be asked. */
    asked: Schema.NullOr(Delegation),
  }),
  message: Message,
  queries: {
    comparison: {
      query: Compare,
      args: ({ model: { asked }, props: { id, isAtOnce, nameservers } }) => {
        const those = isAtOnce ? nameservers : asked;
        return those === null ? undefined : { params: { id }, query: { nameservers: those } };
      },
    },
  },
}).make({
  init: () => ({ asked: null }),
  update: { Asked: ($) => ({ asked: $.props.nameservers }) },
  parts: (p, { asked }) => ({
    /** Nothing as long as none were asked. */
    lines: (p.props.isAtOnce ? p.props.nameservers : asked) === null ? null : p.queries.comparison,
    check: p.part("button", (b) => b.on("click", Message.Asked())),
  }),
});

type Lines = AsyncResult.AsyncResult<ReadonlyArray<Compared>, Failure>;

/** The records of a domain beside what the name servers answer that were asked. */
export const Comparison = <M, C extends View.Children<M>[number]>(
  h: Html.H<M>,
  words: Wording,
  /** The button that asks them. */
  check: C,
  lines: Lines | null,
) => {
  const { comparison: own, records } = words.messages.registry;
  return Part(
    h,
    { title: own.title, more: check },
    lines === null
      ? h.p.class("faint").children(own.notYet)
      : Loaded(h, words, lines, (all) =>
          Table(h, words, {
            rows: all,
            key: ({ record }) => recordKey(record),
            empty: { add: null },
            columns: [
              { name: records.host, cell: ({ record }) => h.code(shortly(record)) },
              { name: own.now, cell: ({ record }) => h.code.children(valueOf(record)) },
              {
                name: own.planned,
                cell: ({ found }) =>
                  found === null || Array.isReadonlyArrayEmpty(found)
                    ? "–"
                    : h.div.children(
                        ...Array.map(found, (record) =>
                          h.div.key(recordKey(record)).children(h.code.children(valueOf(record))),
                        ),
                      ),
              },
              {
                name: own.result,
                cell: (line) =>
                  line.found === null
                    ? Status(h, "quiet", own.silent)
                    : isAnswered(line)
                      ? Status(h, "good", own.same)
                      : Array.isReadonlyArrayEmpty(line.found)
                        ? Status(h, "bad", own.missing)
                        : Status(h, "warn", own.differs),
              },
            ],
          }),
        ),
  );
};
