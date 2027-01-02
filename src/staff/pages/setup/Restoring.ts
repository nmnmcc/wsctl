/** The step before rules are again as an older version has them: what changes, for whom, and who hears of it. */
import { Option, Schema, String, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { TextField } from "#components/Control";
import { Loaded } from "#components/Loaded";
import { Finish } from "#components/Submission";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { type RuleName, RulesChange } from "#domain/SettingsVersions";
import { VersionNumber } from "#domain/Versions";

import { Texts } from "../../Texts.ts";
import { ValueLines } from "../../Values.ts";
import { Visit } from "../../Visit.ts";
import { ListDepartments } from "../support/Desk.ts";
import { MovedSuspensions } from "./MovedSuspensions.ts";
import { GetSettings } from "./Parts.ts";
import { publishButton } from "./Publishing.ts";
import { comparisonIn } from "./RuleValues.ts";
import { SaveSafeguards, SaveSettings } from "./SectionForm.ts";
import { TellingCustomers } from "./TellingCustomers.ts";

const Events = UiSchema.TaggedEnum({ Restored: { number: VersionNumber } });
const Message = UiSchema.TaggedEnum({
  Noted: { note: Schema.String },
  Told: { tellsCustomers: Schema.Boolean },
  Restored: { number: VersionNumber },
});

export const Restoring = Html.component({
  name: "Restoring",
  props: Schema.Struct({
    /** The rules as they are to be again. */
    rules: RulesChange,
    /** The version that they are from, and the one that holds. */
    from: VersionNumber,
    current: VersionNumber,
    /** Where the page is without this. */
    back: Schema.String,
  }),
  model: Schema.Struct({ note: Schema.String, tellsCustomers: Schema.Boolean }),
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    now: { query: GetSettings, args: () => ({}) },
    departments: { query: ListDepartments, args: () => ({}) },
  },
})
  .make({
    init: () => ({ note: "", tellsCustomers: true }),
    update: {
      Noted: ($, { note }) => ({ ...$.model, note }),
      Told: ($, { tellsCustomers }) => ({ ...$.model, tellsCustomers }),
      Restored: ($, { number }) => $.set($.model).emit(Events.Restored({ number })),
    },
    view: (h, { note, tellsCustomers }) => {
      const { texts, visit, words } = h.reads;
      const { settings, setup } = texts;
      const { versions: own } = setup;
      const { count, number } = words.format;
      const { back, current, from, rules } = h.props;
      const departments = Option.getOrElse(AsyncResult.value(h.queries.departments), () => []);
      return Loaded(h, words, h.queries.now, (now) => {
        const compare = comparisonIn(words, texts, { currencies: visit.site.currencies, departments });
        const names: ReadonlyArray<RuleName> = Struct.keys(rules);
        const next = { ...now, ...rules };
        return h.div.class("stack stack-l").children(
          Table(h, words, {
            rows: names,
            key: (rule) => rule,
            empty: { add: null },
            columns: [
              { name: own.rule, cell: (rule) => settings.setting[rule].label },
              {
                name: own.version(number(current)),
                cell: (rule) => ValueLines(h, `${rule} before`, compare(rule, now, next)[0]),
              },
              {
                name: own.version(number(current + 1)),
                cell: (rule) => h.strong(ValueLines(h, `${rule} after`, compare(rule, now, next)[1])),
              },
            ],
          }),
          rules.suspendAfter !== undefined && visit.may("billing") && MovedSuspensions(h, { props: { version: from } }),
          TextField(h, words, {
            id: h.id("note"),
            name: "note",
            label: own.note,
            value: note,
            isRequired: false,
            onUpdate: (text) => Message.Noted({ note: text }),
          }),
          rules.suspendAfter !== undefined &&
            TellingCustomers(h, {
              props: { suspendAfter: rules.suspendAfter, tellsCustomers },
              onEmit: { Told: ({ tellsCustomers: tells }) => Message.Told({ tellsCustomers: tells }) },
            }),
          Finish(
            h,
            words,
            back,
            publishButton(rules)(h, {
              key: "restore",
              props: {
                subject: {
                  rules,
                  note: String.isNonEmpty(String.trim(note)) ? note : own.restored(number(from)),
                  tellsCustomers,
                },
                label: own.restore(count(names.length)),
                look: "main",
              },
              onEmit: { Done: ({ result }) => Message.Restored({ number: result }) },
            }),
          ),
        );
      });
    },
  })
  .pipe(Component.provide([GetSettings.layer, ListDepartments.layer, SaveSettings.layer, SaveSafeguards.layer]));
