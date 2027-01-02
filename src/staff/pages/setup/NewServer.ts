/**
 * A server is tried before it is added: what is asked beyond the way in comes once wsctl was let in. One that cannot answer
 * yet, such as behind a firewall that opens tomorrow, is added all the same, but nothing is set up there until staff say so.
 */
import { Array, Equal, Option, Schema } from "effect";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head, Part } from "#components/Record";
import { Facts, Notice } from "#components/Show";
import { Words } from "#components/Words";
import { ServerId } from "#domain/Ids";
import { ModuleName, PanelView } from "#domain/Modules";
import type { ServerTrial } from "#domain/Servers";
import { moduleName } from "#localization/Cells";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import {
  accessValues,
  AddForm,
  AddInputs,
  AddServer,
  Entering,
  foundPlace,
  ListPanels,
  TryForm,
  TryInputs,
  TryServer,
} from "./ServerForm.ts";
import { TrialResult, TrialState, Tried } from "./ServerTrial.ts";

const { Server: address } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({
  Tried: Tried.fields,
  /** It is to be added although wsctl did not get in. */
  Settled: {},
  /** The way in is to be another one after all. */
  Reopened: {},
  Added: { id: ServerId },
});

const read = Schema.decodeOption(Entering);

/** What was sent has been read by the same schema, so it reads again. */
const told = (trial: ServerTrial, values: Parameters<typeof read>[0]) =>
  Option.getOrUndefined(Option.map(read(values), (access) => Message.Tried({ access, trial })));

/**
 * What is asked step by step. It is no part of the page itself: the browser makes whatever holds a secret anew, and a page
 * that did would be empty for a moment after it had arrived.
 */
const Adding = Html.component({
  name: "Adding",
  props: Schema.Struct({
    panels: Schema.Array(PanelView),
    /** The panel that is chosen before somebody chooses one. */
    first: ModuleName,
  }),
  model: Schema.Struct({
    /** What was tried last. */
    tried: Schema.NullOr(Tried),
    /** Whether the way in stands, and the rest is asked. */
    isSettled: Schema.Boolean,
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => ({ tried: null, isSettled: false }),
    update: {
      Tried: (_, tried) => ({ tried, isSettled: tried.trial.trouble === null }),
      Settled: ($) => ({ ...$.model, isSettled: true }),
      Reopened: ($) => ({ ...$.model, isSettled: false }),
      Added: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)),
    },
    view: (h, { isSettled, tried }) => {
      const { texts, visit, words } = h.reads;
      const { first, panels } = h.props;
      const own = texts.setup.servers;
      const { trial: texted } = own;
      if (isSettled && tried !== null) {
        const { access, trial } = tried;
        return h.div.class("stack stack-l").children(
          Part(
            h,
            { title: own.access, more: TrialState(h, words, texts, trial) },
            Facts(h, [
              [own.panel, moduleName(access.module, words.naming)],
              [own.hostname, access.hostname],
              [own.port, `${trial.port}`],
              [own.username, access.username],
            ]),
            Button(h, { label: texted.change, onPress: Message.Reopened() }),
          ),
          AddForm(h, {
            props: { subject: access, initial: { ...foundPlace(trial), disabled: trial.trouble !== null } },
            onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
            // The first currency is the default one, in which the operator thinks.
            view: (form) =>
              AddInputs(h, words, texts, form, Array.head(visit.site.currencies), StaffRoute.Servers.href()),
          }),
        );
      }
      return TryForm(h, {
        props: { subject: null, initial: accessValues(tried?.access ?? null, first), success: null },
        onEmit: { Sent: ({ result, values }) => told(result, values) },
        view: (form) => {
          // What was found out holds for what was tried, and not for what somebody has entered since.
          const shown = Option.filter(Option.fromNullOr(tried), ({ access }) =>
            Option.exists(read(form.whole.value), (entered) => Equal.equals(entered, access)),
          );
          return h.div.class("columns columns-l").children(
            TryInputs(
              h,
              words,
              texts,
              form,
              panels,
              Option.getOrNull(Option.map(shown, ({ trial }) => TrialState(h, words, texts, trial))),
            ),
            Option.match(shown, {
              onNone: () => Part(h, { title: texted.title }, h.p.class("faint").children(texts.connections.untested)),
              onSome: (found) =>
                h.div.class("stack stack-l").children(
                  TrialResult(h, {
                    props: found,
                    onEmit: { Tried: (again) => Message.Tried({ access: again.access, trial: again.trial }) },
                  }),
                  Button(h, { label: texted.anyway, onPress: Message.Settled() }),
                ),
            }),
          );
        },
      });
    },
  })
  .pipe(Component.provide([AddServer.layer, TryServer.layer]));

export const NewServer = Html.component({
  name: "NewServer",
  props: Schema.Struct({ route: StaffRoute.subset(["NewServer"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { panels: { query: ListPanels, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      return Page(h, {
        props: { title: texts.titles.NewServer },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, { title: page.title(h.h1) }),
            Loaded(h, words, h.queries.panels, (panels) =>
              Option.match(
                Array.findFirst(panels, ({ enabled }) => enabled),
                {
                  onNone: () =>
                    Notice(
                      h,
                      "info",
                      texts.setup.servers.noPanels,
                      " ",
                      h.a.attr("href", StaffRoute.Plugins.href()).children(texts.titles.Plugins),
                    ),
                  onSome: ({ name }) => Adding(h, { props: { panels, first: name } }),
                },
              ),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide(ListPanels.layer));
