/** The taxes: the rules for them, what customers pay by these, how they are calculated, and who checks tax numbers. */
import { Array, Number, Option, Order, pipe, Result, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { PlaceForm } from "#components/Address";
import { Editing } from "#components/Editing";
import * as Fields from "#components/Fields";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Part } from "#components/Record";
import { Notice, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import type { ConnectionView } from "#domain/Connections";
import { memberStates } from "#domain/EuropeanUnion";
import { TaxRuleId } from "#domain/Ids";
import type { ModuleView } from "#domain/Modules";
import { type SettingsForm as Rules, sectionOf } from "#domain/Settings";
import { isUnionOpen, type TaxRuleView, unruledStates } from "#domain/TaxRules";

import { commands } from "../../Client.ts";
import { modulePlace } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { classNamed } from "../../TaxField.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { At, State } from "./ConnectionParts.ts";
import {
  GetSettingsDraft,
  GetUnionRules,
  ListConnections,
  ListOffers,
  ListTaxRules,
  ListTaxServices,
} from "./Parts.ts";
import { DraftSettings, filled as filledRules, SaveSettings, saying, SectionForm } from "./SectionForm.ts";
import { SectionHead } from "./SectionHead.ts";
import { TaxClasses } from "./TaxClasses.ts";
import { AddForm, blank, EditForm, filled, layers, ruleFields, unionFields, UnionForm } from "./TaxRuleForms.ts";
import { TaxTrial } from "./TaxTrial.ts";

class RemoveTaxRule extends UiHttpApi.CommandService<RemoveTaxRule>()("staff/RemoveTaxRule", {
  ...commands,
  group: "setup",
  endpoint: "removeTaxRule",
}) {}

const Menu = More.make("Menu", TaxRuleId, {
  remove: More.doing({
    command: RemoveTaxRule,
    needs: "settings.delete",
    args: (id: TaxRuleId) => ({ params: { id } }),
  }),
});

const { TaxRules: address } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({ Saved: {} });

/** From so many on, states in which nobody is stand in one row. */
const few = 4;

type Row =
  | { readonly _tag: "Others"; readonly rules: Array.NonEmptyReadonlyArray<TaxRuleView> }
  | { readonly _tag: "Rule"; readonly rule: TaxRuleView };

/** What a row says of one rule, and of several if it is the same for all of them. */
const told =
  (say: (rule: TaxRuleView) => string) =>
  (row: Row): string =>
    row._tag === "Rule" ? say(row.rule) : Array.join(Array.dedupe(Array.map(row.rules, say)), " · ");

const single = (rule: TaxRuleView): Row => ({ _tag: "Rule", rule });

/** The rules in rows. Those for the other states of the European Union in which no customer is are told in one. */
export const rowsOf = (
  rules: ReadonlyArray<TaxRuleView>,
  home: string | null,
  isUnfolded: boolean,
): ReadonlyArray<Row> => {
  const [quiet, shown] = Array.partition(rules, (rule) =>
    rule.level === 1 &&
    rule.customers === 0 &&
    rule.country !== home &&
    Array.some(memberStates, (state) => state === rule.country)
      ? Result.succeed(rule)
      : Result.fail(rule),
  );
  if (quiet.length < few || !Array.isReadonlyArrayNonEmpty(quiet)) return Array.map(rules, single);
  // The row that has unfolded them stays above them, and folds them again.
  const others: Row = { _tag: "Others", rules: quiet };
  return [...Array.map(shown, single), others, ...(isUnfolded ? Array.map(quiet, single) : [])];
};

export const TaxRules = Html.component({
  name: "TaxRules",
  props: Schema.Struct({ route: StaffRoute.subset(["TaxRules"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    rules: { query: ListTaxRules, args: () => ({}) },
    services: { query: ListTaxServices, args: () => ({}) },
    draft: { query: GetSettingsDraft, args: () => ({}) },
    missing: { query: GetUnionRules, args: () => ({}) },
    authorities: { query: ListOffers, args: () => ({ query: { kind: "authority" as const } }) },
    taxServices: { query: ListOffers, args: () => ({ query: { kind: "taxService" as const } }) },
    connections: { query: ListConnections, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(address.push().pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { catalog, connections: linked, setup, titles } = texts;
      const own = setup.taxRules;
      const { format, language, translate } = words;
      const { common } = words.messages;
      const { class: ofClass, country, edit, product, states, union } = h.props.route.search;
      const levels = { 1: own.first, 2: own.second };
      const said = saying(texts);

      const placeOf = ({ area, country: at, id, taxClassId }: TaxRuleView) => {
        const link = h.a.attr("href", StaffRoute.TaxRules.href({ search: { edit: id } }));
        const kind = classNamed(visit, taxClassId);
        return h.div.children(
          h.div(link.children(at === null ? own.everywhere : format.country(at))),
          at !== null &&
            area !== null &&
            PlaceForm(h, {
              key: id,
              props: { country: Option.some(at), language },
              view: ({ place }) =>
                h.div.class("faint small").children(
                  pipe(
                    place,
                    Option.flatMap(({ areas }) => Array.findFirst(areas, ({ code }) => code === area)),
                    Option.match({ onNone: () => area, onSome: ({ name }) => name }),
                  ),
                ),
            }),
          kind !== null && h.div.class("faint small").children(kind),
        );
      };
      const sourceOf = ({ country: at, source }: TaxRuleView) =>
        source._tag === "Fixed"
          ? own.fixed
          : source._tag === "Divided"
            ? own.divided
            : source._tag === "Asked"
              ? own.byAddress
              : source.country === at
                ? own.published
                : own.publishedIn(format.country(source.country));

      const list = (all: ReadonlyArray<TaxRuleView>, home: string | null) => {
        const isUnfolded = states === "all";
        // The server knows countries by their codes, and whoever reads knows them by their names. That for all comes last.
        const [everywhere, some] = Array.partition(all, (rule) =>
          rule.country === null ? Result.succeed(rule) : Result.fail(rule),
        );
        const rules = [
          ...Array.sortWith(some, ({ country: at }) => (at === null ? "" : format.country(at)), format.order),
          ...everywhere,
        ];
        return Table(h, words, {
          rows: rowsOf(rules, home, isUnfolded),
          key: (row) => (row._tag === "Rule" ? row.rule.id : "others"),
          empty: { add: null, text: own.empty },
          columns: [
            {
              name: own.place,
              cell: (row) =>
                row._tag === "Rule"
                  ? placeOf(row.rule)
                  : h.a
                      .attrs({
                        href: StaffRoute.TaxRules.href({ search: isUnfolded ? {} : { states: "all" } }),
                        "aria-expanded": isUnfolded ? "true" : "false",
                      })
                      .children(
                        own.otherStates(
                          format.count(Array.dedupe(Array.map(row.rules, ({ country: at }) => at)).length),
                        ),
                      ),
            },
            { name: setup.name, cell: told(({ name }) => translate(name)) },
            { name: own.source, cell: told(sourceOf) },
            {
              name: own.rate,
              isNumber: true,
              cell: (row) => {
                if (row._tag === "Rule") return format.rate(row.rule.rate);
                const rates = Array.map(row.rules, ({ rate }) => rate);
                const [least, most] = [Array.min(rates, Order.Number), Array.max(rates, Order.Number)];
                return least === most ? format.rate(least) : own.range(format.rate(least), format.rate(most));
              },
            },
            {
              name: titles.Customers,
              isNumber: true,
              cell: (row) =>
                format.number(
                  row._tag === "Rule"
                    ? row.rule.customers
                    : Number.sumAll(Array.map(row.rules, ({ customers }) => customers)),
                ),
            },
            // Nearly nobody has a second tax, and then this says nothing.
            ...(Array.some(rules, ({ level }) => level === 2)
              ? [{ name: own.level, cell: (row: Row) => (row._tag === "Rule" ? levels[row.rule.level] : own.first) }]
              : []),
            {
              name: null,
              cell: (row) => {
                if (row._tag === "Others") return null;
                const { id, name } = row.rule;
                return Menu(h, {
                  key: id,
                  props: {
                    subject: id,
                    about: translate(name),
                    entries: [
                      {
                        name: "remove",
                        label: common.remove,
                        icon: "delete",
                        isBad: true,
                        doubt: { question: catalog.question(translate(name)), consequence: catalog.consequence },
                      },
                    ],
                  },
                });
              },
            },
          ],
        });
      };

      const calculation = (now: Rules) =>
        SectionForm(h, {
          props: {
            subject: { section: "taxes" },
            initial: filledRules(now),
            success: texts.setup.versions.waits,
            successOtherwise: texts.setup.versions.holds,
          },
          view: (form) => {
            const fields = Fields.of(h, words, form, "rows");
            const { cell } = fields;
            const box = (
              name:
                | "sellsInUnion"
                | "taxCompound"
                | "taxDomains"
                | "taxes"
                | "taxInclusive"
                | "taxLateFees"
                | "taxPerLine"
                | "taxWrittenLines",
            ) => fields.checkbox(cell(name), said(name));
            const { taxes } = form.whole.value;
            return fields.sheet(
              fields.group(
                "calculation",
                { label: own.calculation },
                box("taxes"),
                // The others say how taxes are charged.
                ...(taxes ? [box("taxInclusive"), box("taxCompound"), box("taxPerLine")] : []),
              ),
              taxes &&
                fields.group(
                  "taxed",
                  { label: own.taxed },
                  box("taxDomains"),
                  box("taxLateFees"),
                  box("taxWrittenLines"),
                  box("sellsInUnion"),
                ),
              fields.save("main", texts.setup.versions.atOnce),
            );
          },
        });

      /** Those who can be asked about taxes, and whether they answer. */
      const asked = (
        kind: "authority" | "taxService",
        modules: ReadonlyArray<ModuleView>,
        connections: ReadonlyArray<ConnectionView>,
      ) => {
        const connectionOf = (name: string) =>
          Array.findFirst(
            connections,
            ({ what }) => what._tag === "Module" && what.kind === kind && what.name === name,
          );
        const all = Array.map(modules, ({ label, name }) => ({ label, name, connection: connectionOf(name) }));
        return Table(h, words, {
          rows: all,
          key: ({ name }) => name,
          empty: { add: null },
          columns: [
            {
              name: kind === "authority" ? own.authority : own.service,
              cell: ({ label, name }) => h.a.attr("href", modulePlace[kind](name).href).children(translate(label)),
            },
            {
              name: own.lastAnswer,
              cell: ({ connection }) =>
                pipe(
                  connection,
                  Option.flatMap(({ succeededAt }) => Option.fromNullOr(succeededAt)),
                  Option.match({ onNone: () => "–", onSome: (at) => At(h, words, at) }),
                ),
            },
            {
              name: catalog.state,
              cell: ({ connection }) =>
                Option.match(connection, {
                  onNone: () => Status(h, "quiet", linked.states.off),
                  onSome: (found) => State(h, words, texts, found),
                }),
            },
          ],
        });
      };

      const changes = Option.match(AsyncResult.value(h.queries.draft), {
        onNone: () => [],
        onSome: (draft) => draft.changes,
      });
      const missing = Option.filter(AsyncResult.value(h.queries.missing), ({ countries }) =>
        Array.isReadonlyArrayNonEmpty(countries),
      );
      const ruled = AsyncResult.all({
        rules: h.queries.rules,
        services: h.queries.services,
        draft: h.queries.draft,
      });

      return Page(h, {
        props: { title: titles.TaxRules },
        view: (page) =>
          h.section.class("stack stack-l").children(
            SectionHead(h, words, texts, {
              title: page.title(h.h1),
              section: "taxes",
              changes,
              more: [
                Option.isSome(missing) &&
                  Opening(h, {
                    key: "union",
                    props: {
                      label: own.union,
                      href: StaffRoute.TaxRules.href({ search: { union: "new" } }),
                      look: "side",
                    },
                  }),
                Opening(h, {
                  key: "add",
                  props: {
                    label: own.add,
                    href: StaffRoute.TaxRules.href({ search: { edit: "new" } }),
                    look: "side",
                    icon: "add",
                  },
                }),
              ],
            }),
            Loaded(h, words, ruled, ({ draft, rules, services }) => {
              const now = { ...draft.now, ...draft.rules };
              const { companyAddress } = now;
              const home = companyAddress?.country ?? null;
              return h.div.class("stack stack-l").children(
                // The first one is the default one, in which the operator thinks.
                Option.match(Array.head(visit.site.currencies), {
                  onNone: () => null,
                  onSome: (currency) => {
                    const around = {
                      currency,
                      rules,
                      home: companyAddress,
                      settings: now,
                      taxClasses: visit.taxClasses,
                      asked: Array.flatMap(services, ({ countries }) => countries),
                    };
                    return h.div.class("stack stack-l").children(
                      Editing(h, edit, rules, {
                        adding: {
                          title: own.add,
                          form: () =>
                            AddForm(h, {
                              props: { subject: null, initial: blank },
                              onEmit: { Sent: () => Message.Saved() },
                              view: (form) => ruleFields(h, words, texts, form, around),
                            }),
                        },
                        changing: {
                          title: own.edit,
                          form: (rule) =>
                            EditForm(h, {
                              props: { subject: rule.id, initial: filled(rule) },
                              onEmit: { Sent: () => Message.Saved() },
                              view: (form) => ruleFields(h, words, texts, form, around),
                            }),
                        },
                      }),
                      Front(h, {
                        props: { title: union === "new" && Option.isSome(missing) ? own.union : null, name: "union" },
                        slots: {
                          form: Option.match(missing, {
                            onNone: () => null,
                            onSome: (proposal) =>
                              UnionForm(h, {
                                props: { subject: null, initial: { name: proposal.name, way: "theirs" } },
                                onEmit: { Sent: () => Message.Saved() },
                                view: (form) => unionFields(h, words, texts, form, { missing: proposal, home }),
                              }),
                          }),
                        },
                      }),
                      Part(h, { title: own.rules }, list(rules, home)),
                      TaxClasses(h, {
                        props: {
                          isAsked: Array.isReadonlyArrayNonEmpty(services),
                          ...(ofClass === undefined ? {} : { edit: ofClass }),
                        },
                      }),
                      !now.taxes && Notice(h, "warn", h.span(own.areOff)),
                      isUnionOpen(rules, now) &&
                        Notice(
                          h,
                          "warn",
                          h.a
                            .attr("href", StaffRoute.TaxRules.href({ search: { union: "new" } }))
                            .children(own.unionOpen(format.count(unruledStates(rules, home).length))),
                        ),
                      companyAddress !== null &&
                        now.taxes &&
                        TaxTrial(h, {
                          props: {
                            home: { country: companyAddress.country, area: companyAddress.area },
                            currency,
                            asked: around.asked,
                            calculation: now,
                            isDrafted: Array.some(changes, ({ rule }) => sectionOf[rule] === "taxes"),
                            rules,
                            ...(product === undefined ? {} : { product }),
                            ...(country === undefined ? {} : { country }),
                          },
                        }),
                    );
                  },
                }),
                calculation(now),
              );
            }),
            Part(
              h,
              { title: own.checks },
              Loaded(
                h,
                words,
                AsyncResult.all({ modules: h.queries.authorities, connections: h.queries.connections }),
                ({ connections, modules }) => asked("authority", modules, connections),
              ),
            ),
            Part(
              h,
              { title: own.services },
              Loaded(
                h,
                words,
                AsyncResult.all({ modules: h.queries.taxServices, connections: h.queries.connections }),
                ({ connections, modules }) => asked("taxService", modules, connections),
              ),
            ),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListTaxRules.layer,
      ListTaxServices.layer,
      GetSettingsDraft.layer,
      DraftSettings.layer,
      SaveSettings.layer,
      GetUnionRules.layer,
      ListOffers.layer,
      ListConnections.layer,
      RemoveTaxRule.layer,
      ...layers,
    ]),
  );
