/** One of the steps without which no customer can come, with all of them beside it. After it follows the next one. */
import { Array, Option, Schema } from "effect";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Words } from "#components/Words";
import { RequiredStep, stepsLeft } from "#domain/Health";
import { MailAccountId } from "#domain/Ids";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { CompanyStep } from "./CompanyStep.ts";
import { GetFirstSteps } from "./Counts.ts";
import { MailStep } from "./MailStep.ts";
import { PaymentStep } from "./PaymentStep.ts";
import { ProductStep } from "./ProductStep.ts";
import { needed, StepList } from "./StepList.ts";

const { FirstStep: one, FirstSteps: all, MailAccount: account } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({
  /** What was asked for is there, and another step is next, unless none is left. */
  Did: { next: Schema.NullOr(RequiredStep) },
  Waits: { id: MailAccountId },
});

export const FirstStep = Html.component({
  name: "FirstStep",
  props: Schema.Struct({ route: StaffRoute.subset(["FirstStep"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { first: { query: GetFirstSteps, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: {
      Did: ($, { next }) =>
        $.run((next === null ? all.push({}) : one.push({ params: { step: next } })).pipe(Command.asNoop)),
      Waits: ($, { id }) => $.run(account.push({ params: { id } }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { step } = h.props.route.params;
      const title = texts.health.first.step[step];
      return Page(h, {
        props: { title },
        view: (page) =>
          Loaded(h, words, h.queries.first, ({ steps }) => {
            const slots = { title: page.title(h.h1), steps: StepList(h, h.reads, steps, step) };
            const Did = () =>
              Message.Did({
                // What was just done may not have come back from the server yet.
                next: Option.getOrNull(Array.findFirst(stepsLeft(steps), (left) => left !== step)),
              });
            if (!visit.may(needed[step])) {
              return h.section
                .class("stack stack-l")
                .children(Head(h, { title: slots.title }), h.div.class("stepwise").children(slots.steps));
            }
            return h.section.children(
              {
                company: () => CompanyStep(h, { key: step, slots, onEmit: { Did } }),
                mail: () =>
                  MailStep(h, { key: step, slots, onEmit: { Did, Waits: ({ id }) => Message.Waits({ id }) } }),
                payment: () => PaymentStep(h, { key: step, slots, onEmit: { Did } }),
                product: () => ProductStep(h, { key: step, slots, onEmit: { Did } }),
              }[step](),
            );
          }),
      });
    },
  })
  .pipe(Component.provide([GetFirstSteps.layer]));
