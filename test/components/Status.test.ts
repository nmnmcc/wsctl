/** How the state of something is said, wherever it is named. */
import { layer } from "@effect/vitest";
import { Effect, Layer, Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { InvoiceBadge } from "#components/Status";
import { Words } from "#components/Words";
import { addDays, type CalendarDate } from "#domain/CalendarDate";
import { HoldKind } from "#domain/Hold";
import { InvoiceStatus } from "#domain/Vocabulary";

import { reader, router } from "../support/reader.ts";

/** An invoice that was, or is, due so many days after today. */
const InvoicePage = Component.provide(
  Html.component({
    name: "InvoicePage",
    props: Schema.Struct({ status: InvoiceStatus, hold: Schema.NullOr(HoldKind), inDays: Schema.Int }),
    model: Schema.Null,
    message: Schema.Never,
    reads: { words: Words },
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { hold, inDays, status } = h.props;
      const dueOn: CalendarDate = addDays(h.reads.words.today, inDays);
      return h.main(InvoiceBadge(h, h.reads.words, { status, hold, dueOn }));
    },
  }),
  [{ provider: Words, props: () => reader }],
);

layer(router.pipe(Layer.provideMerge(TestHost.layer())), { buildPerTest: true })("An invoice", (test) => {
  test.effect.each([
    [{ status: "unpaid", hold: null, inDays: 0 }, "Offen"],
    [{ status: "unpaid", hold: null, inDays: -1 }, "1 Tag überfällig"],
    [{ status: "unpaid", hold: null, inDays: -2 }, "2 Tage überfällig"],
    // Why it is left alone says more than for how long.
    [{ status: "unpaid", hold: "Promise", inDays: -2 }, "Zahlung zugesagt"],
    [{ status: "paid", hold: null, inDays: -2 }, "Bezahlt"],
  ] as const)("says whether it is late, and else its status: %s", ([invoice, said]) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(InvoicePage, invoice);
      yield* play.expect(Locator.tag("main")).toHaveText(said);
    }),
  );
});
