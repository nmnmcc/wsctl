/** What administrators have changed in the settings and not published: what each rule is, and what it would be. */
import { Array, Option, Result, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import * as Action from "#components/Action";
import { TextField } from "#components/Control";
import { Leave } from "#components/Leave";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Figures, Head } from "#components/Record";
import { Empty, Moment, Recent, Status } from "#components/Show";
import { Table } from "#components/Table";
import { told } from "#components/Toasts";
import { undoable } from "#components/Undo";
import { Views } from "#components/Views";
import { Words } from "#components/Words";
import { misfits, sectionOf } from "#domain/Settings";
import { PlannedRule, RuleName, SettingsPlan } from "#domain/SettingsVersions";
import { VersionNumber } from "#domain/Versions";

import { commands } from "../../Client.ts";
import { addressOfRules } from "../../Navigation.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { ValueLines } from "../../Values.ts";
import { Visit } from "../../Visit.ts";
import { ListDepartments } from "../support/Desk.ts";
import { MovedSuspensions } from "./MovedSuspensions.ts";
import { GetSettingsDraft, GetSetupState } from "./Parts.ts";
import { isGuardedRule, isLook, needOf, placeOf, publishButton, publishedAs } from "./Publishing.ts";
import { comparisonIn, valueIn } from "./RuleValues.ts";
import { SaveSafeguards, SaveSettings } from "./SectionForm.ts";
import { TellingCustomers } from "./TellingCustomers.ts";

class UndoDraft extends UiHttpApi.CommandService<UndoDraft>()("staff/UndoDraft", {
  ...commands,
  group: "setup",
  endpoint: "undoDraft",
}) {}
class DiscardDraft extends UiHttpApi.CommandService<DiscardDraft>()("staff/DiscardDraft", {
  ...commands,
  group: "setup",
  endpoint: "discardDraft",
}) {}

class PlanSettings extends UiHttpApi.CommandService<PlanSettings>()("staff/PlanSettings", {
  ...commands,
  group: "setup",
  endpoint: "planSettings",
}) {}

/** Has rules hold by themselves from a time on, or not any more. */
const Plan = Action.make("PlanSettings", SettingsPlan, {
  command: PlanSettings,
  args: (payload) => ({ payload }),
  needs: "settings.change",
});

const Undo = Action.make("UndoDraft", RuleName, { command: UndoDraft, args: (rule) => ({ params: { rule } }) });
const Discard = Action.make("DiscardDraft", Schema.Null, { command: DiscardDraft, args: () => ({}) });

const { SettingsVersions: versions } = Router.navigable(StaffRoute);

const isPlanned = Schema.is(PlannedRule);

const Message = UiSchema.TaggedEnum({
  Chose: { rules: Schema.Array(RuleName) },
  Noted: { note: Schema.String },
  Timed: { at: Schema.String },
  Told: { tellsCustomers: Schema.Boolean },
  Planned: {},
  Published: { rules: Schema.Array(RuleName), number: VersionNumber },
});

export const SettingsDraft = Html.component({
  name: "SettingsDraft",
  props: Schema.Struct({ route: StaffRoute.subset(["SettingsDraft"]) }),
  model: Schema.Struct({
    /**
     * Until somebody chooses, it is all that is right and has no time yet, but nothing for which somebody has to be asked who
     * they are, unless there is nothing else.
     */
    chosen: Schema.NullOr(Schema.Array(RuleName)),
    note: Schema.String,
    /** When they are to hold, as it stands in the field. Without that it is now. */
    at: Schema.String,
    /** Whether customers hear of other days on which their services are suspended. */
    tellsCustomers: Schema.Boolean,
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    draft: { query: GetSettingsDraft, args: () => ({}) },
    state: { query: GetSetupState, args: () => ({}) },
    departments: { query: ListDepartments, args: () => ({}) },
  },
})
  .make({
    init: () => ({ chosen: null, note: "", at: "", tellsCustomers: true }),
    update: {
      Chose: ($, { rules }) => ({ ...$.model, chosen: rules }),
      Noted: ($, { note }) => ({ ...$.model, note }),
      Timed: ($, { at }) => ({ ...$.model, at }),
      Told: ($, { tellsCustomers }) => ({ ...$.model, tellsCustomers }),
      Planned: ($) =>
        $.set({ chosen: null, note: "", at: "", tellsCustomers: true }).send(
          ToastProvider,
          told($.reads.texts.catalog.products.scheduled),
        ),
      Published: ($, { number, rules }) => {
        const { texts, words } = $.reads;
        return Array.some(rules, isLook)
          ? $.run(Leave.make({ to: StaffRoute.SettingsVersions.href() }).pipe(Command.asNoop))
          : $.run(versions.push({ search: { number } }).pipe(Command.asNoop)).send(
              ToastProvider,
              undoable(words, publishedAs(number), texts.setup.versions.published(words.format.number(number))),
            );
      },
    },
    view: (h, { at, chosen, note, tellsCustomers }) => {
      const { texts, visit, words } = h.reads;
      const { settings, setup, titles } = texts;
      const { versions: own } = setup;
      const { products: planning } = texts.catalog;
      const { common } = words.messages;
      const { count, instant, number, parseLocalTime } = words.format;
      const time = Option.getOrNull(parseLocalTime(at));
      const { view } = h.props.route.search;
      const departments = Option.getOrElse(AsyncResult.value(h.queries.departments), () => []);
      const needed = AsyncResult.all({ draft: h.queries.draft, state: h.queries.state });

      return LoadedPage(h, words, needed, ({ draft: { changes, now, rules }, state }) => {
        const next = { ...now, ...rules };
        const waits = (rule: RuleName) => Array.some(changes, (change) => change.rule === rule);
        // What is wrong is told at the rule that people would change, if it is in the draft at all.
        const wrong = Array.flatMap(misfits(next), ({ reason, rules: among }) =>
          Array.map(waits(among[0]) ? [among[0]] : Array.filter(among, waits), (rule) => ({
            rule,
            text: words.messages.rule[reason],
            others: Array.filter(among, (one) => one !== rule),
          })),
        );
        const problemOf = (rule: RuleName) => Array.findFirst(wrong, (one) => one.rule === rule);
        const stateOf = (rule: RuleName) =>
          Option.isSome(problemOf(rule)) ? "errors" : isGuardedRule(rule) ? "reserved" : "valid";
        const all = Array.flatMap(["errors", "reserved", "valid"] as const, (kind) =>
          Array.filterMap(changes, ({ rule }) =>
            stateOf(rule) === kind ? Result.succeed({ rule, state: kind }) : Result.failVoid,
          ),
        );
        const madeBy = (rule: RuleName) => Array.findFirst(changes, (change) => change.rule === rule);
        const timeOf = (rule: RuleName) =>
          Option.getOrNull(Option.flatMapNullishOr(madeBy(rule), Struct.get("publishAt")));
        const isOff = (rule: RuleName) =>
          stateOf(rule) === "errors" || !visit.may(needOf(rule)) || (time !== null && !isPlanned(rule));
        const names = Array.map(all, ({ rule }) => rule);
        const publishable = (kind: ReturnType<typeof stateOf>) =>
          Array.filter(names, (rule) => stateOf(rule) === kind && timeOf(rule) === null && !isOff(rule));
        const usual = publishable("valid");
        const proposed = Array.isReadonlyArrayNonEmpty(usual) ? usual : publishable("reserved");
        const ready = Array.filter(chosen ?? proposed, (rule) => waits(rule) && !isOff(rule));
        const known = { currencies: visit.site.currencies, departments };
        const compare = comparisonIn(words, texts, known);
        const valueOf = valueIn(words, texts, known);
        const current = state.version.number;
        const publishing = Struct.pick(rules, ready);
        const views = Array.filter(
          Array.map(["errors", "reserved", "valid"] as const, (name) => ({
            name,
            size: Array.filter(all, (one) => one.state === name).length,
          })),
          ({ size }) => size > 0,
        );

        return Page(h, {
          props: { title: titles.SettingsDraft },
          view: (page) =>
            h.section.class("stack stack-l").children(
              Head(h, {
                title: page.title(h.h1),
                actions: [
                  time !== null &&
                    Array.isReadonlyArrayNonEmpty(ready) &&
                    Plan(h, {
                      key: "plan",
                      props: {
                        subject: { rules: Array.filter(ready, isPlanned), at: time, note, tellsCustomers },
                        label: planning.schedule(count(ready.length)),
                        look: "main",
                      },
                      onEmit: { Done: () => Message.Planned() },
                    }),
                  time === null &&
                    Array.isReadonlyArrayNonEmpty(ready) &&
                    publishButton(publishing)(h, {
                      key: "publish",
                      props: {
                        subject: { rules: publishing, note, tellsCustomers },
                        label: own.publish(count(ready.length)),
                        look: "main",
                      },
                      onEmit: { Done: ({ result }) => Message.Published({ rules: ready, number: result }) },
                    }),
                  Array.isReadonlyArrayNonEmpty(changes) &&
                    Discard(h, {
                      props: {
                        subject: null,
                        label: common.discarding.label,
                        doubt: { question: common.discarding.question, consequence: texts.catalog.consequence },
                      },
                    }),
                ],
              }),
              Figures(h, [
                [own.changes, number(changes.length)],
                [own.errors, wrong.length > 0 ? Status(h, "bad", number(wrong.length)) : null],
                [own.current, h.a.attr("href", StaffRoute.SettingsVersions.href()).children(number(current))],
                [own.next, Array.isReadonlyArrayNonEmpty(changes) ? number(current + 1) : null],
                [
                  own.latest,
                  Option.match(Array.head(changes), {
                    onNone: () => null,
                    onSome: ({ changedAt }) => Moment(h, words, changedAt),
                  }),
                ],
              ]),
              views.length > 1 &&
                Views(h, setup.state, [
                  {
                    label: common.all,
                    count: number(changes.length),
                    href: StaffRoute.SettingsDraft.href(),
                    isCurrent: view === undefined,
                  },
                  ...Array.map(views, ({ name, size }) => ({
                    label: own[name],
                    count: number(size),
                    href: StaffRoute.SettingsDraft.href({ search: { view: name } }),
                    isCurrent: view === name,
                  })),
                ]),
              Array.isReadonlyArrayEmpty(changes)
                ? Empty(h, { text: texts.frame.none.changes })
                : h.div.children(
                    Table(h, words, {
                      rows: Array.filter(names, (rule) => view === undefined || stateOf(rule) === view),
                      empty: { add: null },
                      key: (rule) => rule,
                      choosing: {
                        chosen: ready,
                        name: (rule) => settings.setting[rule].label,
                        isOff,
                        onChosen: (some) => Message.Chose({ rules: some }),
                      },
                      columns: [
                        {
                          name: own.rule,
                          cell: (rule) =>
                            h.a.attr("href", addressOfRules(sectionOf[rule])).children(settings.setting[rule].label),
                        },
                        { name: own.place, cell: (rule) => placeOf(texts, rule) },
                        {
                          name: texts.permissions.before,
                          cell: (rule) => ValueLines(h, `${rule} before`, compare(rule, now, next)[0]),
                        },
                        {
                          name: texts.permissions.after,
                          cell: (rule) => ValueLines(h, `${rule} after`, compare(rule, now, next)[1]),
                        },
                        {
                          name: setup.roles.staff,
                          cell: (rule) =>
                            Option.match(madeBy(rule), {
                              onNone: () => null,
                              onSome: ({ admin, changedAt }) =>
                                h.div.children(
                                  admin ?? "–",
                                  h.div.class("faint").children(Recent(h, words, changedAt)),
                                ),
                            }),
                        },
                        {
                          name: setup.state,
                          cell: (rule) =>
                            Option.match(problemOf(rule), {
                              onSome: ({ others, text }) =>
                                h.div.children(
                                  Status(h, "bad", text),
                                  // It does not fit them as they would be, whether they wait as well or hold already.
                                  ...Array.map(others, (other) =>
                                    h.div
                                      .key(other)
                                      .class("faint")
                                      .children(
                                        h.div.children(
                                          h.a
                                            .attr("href", addressOfRules(sectionOf[other]))
                                            .children(settings.setting[other].label),
                                        ),
                                        ValueLines(h, `${rule} ${other}`, valueOf(other, next)),
                                      ),
                                  ),
                                ),
                              onNone: () => {
                                const due = timeOf(rule);
                                if (due !== null && isPlanned(rule)) {
                                  return h.div.children(
                                    Status(h, "quiet", planning.planned(instant(due))),
                                    Plan(h, {
                                      key: `time ${rule}`,
                                      props: {
                                        subject: { rules: [rule], at: null },
                                        label: planning.unschedule,
                                        look: "text",
                                      },
                                    }),
                                  );
                                }
                                return isGuardedRule(rule)
                                  ? Status(h, "warn", visit.may("all") ? own.confirmed : own.beyond)
                                  : Status(h, "good", own.valid);
                              },
                            }),
                        },
                        {
                          name: null,
                          isShort: true,
                          cell: (rule) =>
                            Undo(h, {
                              key: rule,
                              props: {
                                subject: rule,
                                label: common.undo,
                                look: "text",
                                object: settings.setting[rule].label,
                              },
                            }),
                        },
                      ],
                    }),
                  ),
              visit.may("billing") && MovedSuspensions(h, { props: { version: null } }),
              // A time leaves out what cannot wait for one, so it stays in reach when nothing is left.
              (time !== null || Array.isReadonlyArrayNonEmpty(ready)) &&
                h.div.class("card stack").children(
                  h.div.class("columns").children(
                    TextField(h, words, {
                      id: h.id("at"),
                      name: "at",
                      type: "datetime-local",
                      label: planning.publishAt,
                      hint: planning.publishAtHint,
                      value: at,
                      isRequired: false,
                      onUpdate: (text) => Message.Timed({ at: text }),
                    }),
                    TextField(h, words, {
                      id: h.id("note"),
                      name: "note",
                      label: own.note,
                      value: note,
                      isRequired: false,
                      onUpdate: (text) => Message.Noted({ note: text }),
                    }),
                  ),
                  publishing.suspendAfter !== undefined &&
                    TellingCustomers(h, {
                      props: { suspendAfter: publishing.suspendAfter, tellsCustomers },
                      onEmit: { Told: ({ tellsCustomers: tells }) => Message.Told({ tellsCustomers: tells }) },
                    }),
                ),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      GetSettingsDraft.layer,
      GetSetupState.layer,
      ListDepartments.layer,
      SaveSettings.layer,
      SaveSafeguards.layer,
      PlanSettings.layer,
      UndoDraft.layer,
      DiscardDraft.layer,
    ]),
  );
