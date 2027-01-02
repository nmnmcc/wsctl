/** How far an installation is on its way to the first customer. What is there says by itself which steps are done. */
import { Array, Option, Result, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Figures, Head, Part } from "#components/Record";
import { Status } from "#components/Show";
import { Words } from "#components/Words";
import { isRequired, stepsLeft } from "#domain/Health";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { OpenButton, OpenSite } from "../setup/OpenSite.ts";
import { GetFirstSteps } from "./Counts.ts";
import { StepTable } from "./StepList.ts";

export const FirstSteps = Html.component({
  name: "FirstSteps",
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { first: { query: GetFirstSteps, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { health, titles } = texts;
      const { first: own } = health;
      const { format } = words;
      const known = Option.getOrNull(AsyncResult.value(h.queries.first));

      return Page(h, {
        props: { title: titles.FirstSteps },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                known?.pages === "unopened" &&
                  OpenButton(h, {
                    props: {
                      subject: null,
                      label: own.openStore,
                      isOff: Array.isReadonlyArrayNonEmpty(stepsLeft(known.steps)),
                      success: own.opened,
                    },
                  }),
                Opening(h, {
                  key: "move",
                  props: { label: own.moving, href: StaffRoute.NewImport.href(), needs: "all" },
                }),
                Opening(h, {
                  key: "import",
                  props: { label: own.importing, href: StaffRoute.EnterHoldings.href(), needs: "services.change" },
                }),
              ],
            }),
            Loaded(h, words, h.queries.first, ({ pages, steps, version }) => {
              const [required, later] = Array.partition(steps, (state) =>
                isRequired(state.step) ? Result.succeed(state) : Result.fail(state),
              );
              const done = (some: typeof steps) =>
                own.ofAll(format.number(Array.filter(some, ({ isDone }) => isDone).length), format.number(some.length));
              return h.div.class("stack stack-l step-tables").children(
                Figures(h, [
                  [own.store, own.stores[pages]],
                  [own.required, done(required)],
                  [own.later, done(later)],
                  [
                    own.step.payment,
                    Array.some(required, ({ isTest, step }) => step === "payment" && isTest)
                      ? Status(h, "warn", own.test)
                      : null,
                  ],
                  [own.version, version],
                ]),
                Array.isReadonlyArrayNonEmpty(required) &&
                  Part(h, { title: own.required }, StepTable(h, h.reads, required)),
                Array.isReadonlyArrayNonEmpty(later) && Part(h, { title: own.later }, StepTable(h, h.reads, later)),
              );
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([GetFirstSteps.layer, OpenSite.layer]));
