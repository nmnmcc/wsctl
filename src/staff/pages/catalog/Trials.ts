/** Trials of the setup of a product: the form that begins one, and the list of those that were. */
import { Array, DateTime, Duration, Number, Option, Order, pipe, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Status } from "#components/Show";
import { Table } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import { ProductId, TrialId } from "#domain/Ids";
import { PanelName } from "#domain/Modules";
import { type SetupTaken, TrialInput, type TrialView } from "#domain/Trials";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, queries } from "../../Client.ts";
import type { Reader } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListPackageServers } from "./ServerPackages.ts";

export class ListTrials extends UiHttpApi.QueryService<ListTrials>()("staff/ListTrials", {
  ...queries,
  group: "trials",
  endpoint: "trials",
}) {}
export class ListSetups extends UiHttpApi.QueryService<ListSetups>()("staff/ListSetups", {
  ...queries,
  group: "trials",
  endpoint: "setups",
}) {}
export class TryProduct extends UiHttpApi.CommandService<TryProduct>()("staff/TryProduct", {
  ...commands,
  group: "trials",
  endpoint: "tryProduct",
}) {}

const TryForm = Form.about("TryForm", ProductId, {
  input: TrialInput,
  command: TryProduct,
  args: (payload, id) => ({ params: { id }, payload }),
  needs: "catalog.change",
});

const { ProductTrial: trialPage } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({ Tried: { trial: TrialId } });

/** The form in front of a page of a product. It leads to the trial once it is known how that went. */
export const Trying = Html.component({
  name: "Trying",
  props: Schema.Struct({
    id: ProductId,
    panel: PanelName,
    /** The domain of the trial before, which is as good for the next. */
    domain: Schema.NullOr(Schema.String),
    isOpen: Schema.Boolean,
    /** Where the page is without this form. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { servers: { query: ListPackageServers, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: {
      Tried: ($, { trial }) => $.run(trialPage.push({ params: { id: $.props.id, trial } }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { back, domain, id, isOpen, panel } = h.props;
      const { texts, visit, words } = h.reads;
      const own = texts.catalog.trials;
      return Front(h, {
        props: { title: isOpen ? own.start : null, name: "do" },
        slots: {
          form: !isOpen
            ? null
            : Loaded(h, words, h.queries.servers, (servers) =>
                TryForm(h, {
                  props: {
                    subject: id,
                    initial: { domain: domain ?? `trial.${new URL(visit.site.url).hostname}`, serverId: null },
                    success: null,
                  },
                  onEmit: { Sent: ({ result }) => Message.Tried({ trial: result }) },
                  view: (form) => {
                    const fields = Fields.of(h, words, form);
                    const usable = Array.filter(servers, ({ module }) => module === panel);
                    return fields.form(
                      fields.text(fields.cell("domain"), { label: own.domain }),
                      usable.length > 1 &&
                        fields.optionalSelect(fields.cell("serverId"), {
                          label: own.server,
                          none: own.next,
                          options: Array.map(usable, (server) => ({ value: server.id, label: server.name })),
                        }),
                      h.p.class("faint small").children(own.consequence),
                      fields.finish(own.start, back),
                    );
                  },
                }),
              ),
        },
      });
    },
  })
  .pipe(Component.provide([ListPackageServers.layer, TryProduct.layer]));

/** How long the panel was at work on a trial, without what came after it. */
export const durationOf = ({ steps }: TrialView): number =>
  Number.sumAll(Array.map(steps, ({ step, took }) => (step === "mail" || step === "terminate" ? 0 : took)));

/** The step at which a trial has failed, if it did at one. */
export const failureOf = ({ steps }: TrialView) =>
  Array.findFirst(steps, ({ step, trouble }) => trouble !== null && step !== "terminate");

export const TrialState = <M>(h: Html.H<M>, { catalog: { trials: own } }: StaffTexts, { result }: TrialView) =>
  result === null
    ? Status(h, "info", own.running)
    : Status(h, result === "passed" ? "good" : "bad", own.results[result]);

/** The trials of a product, of which the page may show one. */
export const TrialTable = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  {
    current,
    id,
    trials,
  }: { readonly id: ProductId; readonly trials: ReadonlyArray<TrialView>; readonly current: TrialId },
) => {
  const own = texts.catalog.trials;
  const { format } = words;
  return Table(h, words, {
    rows: trials,
    key: (trial) => trial.id,
    current,
    empty: { text: own.none, add: null },
    columns: [
      {
        name: own.startedAt,
        cell: (trial) =>
          trial.id === current
            ? h.strong(format.instant(trial.startedAt))
            : h.a
                .attr("href", StaffRoute.ProductTrial.href({ params: { id, trial: trial.id } }))
                .children(format.instant(trial.startedAt)),
      },
      { name: own.server, cell: ({ server }) => server.name },
      {
        name: texts.logs.calls.took,
        isNumber: true,
        room: 4,
        cell: (trial) => format.duration(Duration.millis(durationOf(trial))),
      },
      {
        name: own.step,
        cell: (trial) => Option.match(failureOf(trial), { onNone: () => null, onSome: ({ step }) => own.steps[step] }),
      },
      { name: own.result, isShort: true, cell: (trial) => TrialState(h, texts, trial) },
    ],
  });
};

/** The times that a product was set up last, for customers and as a trial, where there is little room. */
export const SetupTable = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  visit: Reader,
  {
    id,
    setups,
    trials,
  }: {
    readonly id: ProductId;
    readonly setups: ReadonlyArray<SetupTaken>;
    readonly trials: ReadonlyArray<TrialView>;
  },
) => {
  const own = texts.catalog.trials;
  const { calls } = texts.logs;
  const { format } = words;
  const rows = pipe(
    [
      ...Array.map(setups, ({ at, failed, id: key, serviceId, took }) => ({
        key,
        at,
        took,
        isTrial: false,
        href: visit.sees("Service") ? StaffRoute.Service.href({ params: { id: serviceId } }) : null,
        state: failed ? Status(h, "bad", calls.failed) : Status(h, "good", calls.succeeded),
      })),
      ...Array.map(trials, (trial) => ({
        key: trial.id,
        at: trial.startedAt,
        took: durationOf(trial),
        isTrial: true,
        href: StaffRoute.ProductTrial.href({ params: { id, trial: trial.id } }),
        state: TrialState(h, texts, trial),
      })),
    ],
    Array.sortWith(({ at }) => at, Order.flip(DateTime.Order)),
  );
  return Table(h, words, {
    rows,
    key: ({ key }) => key,
    empty: { text: own.never, add: null },
    columns: [
      {
        name: own.startedAt,
        cell: ({ at, href, isTrial }) =>
          h.div.children(
            href === null ? format.instant(at) : h.a.attr("href", href).children(format.instant(at)),
            isTrial && h.div.class("faint small").children(own.trial),
          ),
      },
      { name: calls.took, isNumber: true, room: 4, cell: ({ took }) => format.duration(Duration.millis(took)) },
      { name: own.result, isShort: true, cell: ({ state }) => state },
    ],
  });
};
