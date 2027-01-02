/** What a machine did in the last hour, day, week or month. */
import { Array, type DateTime, Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Columns } from "#components/Chart";
import { Segments } from "#components/Control";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { type Wording, Words } from "#components/Words";
import { CourseSpan, Gauge } from "#domain/Machines";
import { OwnServiceView } from "#domain/Services";

import { Texts } from "../../Texts.ts";
import { GetMachineCourse } from "./Queries.ts";
import { sizeOf } from "./Used.ts";

/** One value as people read it: a part of the whole, a size, or a size in a second. */
const written = (words: Wording, perSecond: (size: string) => string, gauge: Gauge, value: number): string => {
  if (gauge === "load") return words.format.share(value, 1);
  return gauge === "memoryMegabytes" ? sizeOf(words, value) : perSecond(words.format.fileSize(value));
};

const Message = UiSchema.TaggedEnum({ Chose: { span: CourseSpan } });

export const Course = Html.component({
  name: "Course",
  props: Schema.Struct({ service: OwnServiceView }),
  model: Schema.Struct({ span: CourseSpan }),
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: {
    course: {
      query: GetMachineCourse,
      args: ({ model: { span }, props: { service } }) => ({ params: { id: service.id }, query: { span } }),
    },
  },
})
  .make({
    init: () => ({ span: "day" }),
    update: { Chose: ($, { span }) => $.set({ span }) },
    view: (h, { span }) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { course: own, unknown } = texts.services.usage;
      const names: Readonly<Record<Gauge, string>> = { ...own.gauge, memoryMegabytes: messages.machine.memory };
      const isShort = span === "hour" || span === "day";
      const named = (at: DateTime.Utc) => (isShort ? format.time(at) : format.recent(at, at));
      return Part(
        h,
        {
          title: own.title,
          more: Segments(h, {
            label: own.title,
            name: h.id("span"),
            options: Array.map(CourseSpan.literals, (value) => ({ value, label: own.span[value] })),
            value: span,
            onPick: (picked) => Message.Chose({ span: picked }),
          }),
        },
        Loaded(h, words, h.queries.course, (moments) => {
          const charts = Array.flatMap(Gauge.literals, (gauge) => {
            const bars = Array.flatMap(moments ?? [], (moment) => {
              const value = moment[gauge];
              return value === null
                ? []
                : [{ label: named(moment.at), value, written: written(words, own.perSecond, gauge, value) }];
            });
            return Array.isReadonlyArrayEmpty(bars)
              ? []
              : [h.div.key(gauge).children(Columns(h, words, names[gauge], bars))];
          });
          return Array.isReadonlyArrayEmpty(charts)
            ? h.p.class("faint").children(unknown)
            : h.div.class("columns columns-l").children(...charts);
        }),
      );
    },
  })
  .pipe(Component.provide(GetMachineCourse.layer));
