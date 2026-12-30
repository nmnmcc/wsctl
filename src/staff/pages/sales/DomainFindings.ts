/** Where registrars know something else of domains than what is recorded, and the decision which side is right. */
import { Array, Option, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Button } from "#components/Button";
import { Radio } from "#components/Control";
import { Outcomes } from "#components/domain/Outcomes";
import { SettingLines } from "#components/Lines";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Figures, Head, Part } from "#components/Record";
import { Notice, Recent } from "#components/Show";
import { Table } from "#components/Table";
import * as Toggle from "#components/Toggle";
import { Views } from "#components/Views";
import { Words } from "#components/Words";
import { DomainFact, type DomainFinding, FindingDecisions, FindingSide } from "#domain/DomainFindings";
import { DomainOutcome } from "#domain/Domains";
import { moduleName, sidesOf } from "#localization/Cells";

import { commands, queries } from "../../Client.ts";
import { CustomerLink, DomainLink } from "../../Links.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { SaveSettings } from "../setup/SectionForm.ts";

class ListFindings extends UiHttpApi.QueryService<ListFindings>()("staff/ListFindings", {
  ...queries,
  group: "staffDomains",
  endpoint: "findings",
}) {}
class CountFindings extends UiHttpApi.QueryService<CountFindings>()("staff/CountFindings", {
  ...queries,
  group: "staffDomains",
  endpoint: "findingCounts",
}) {}
class SettleFindings extends UiHttpApi.CommandService<SettleFindings>()("staff/SettleFindings", {
  ...commands,
  group: "staffDomains",
  endpoint: "settleFindings",
}) {}
class SyncDomains extends UiHttpApi.CommandService<SyncDomains>()("staff/SyncDomains", {
  ...commands,
  group: "staffDomains",
  endpoint: "syncAll",
}) {}

const SettleButton = Action.make("SettleFindings", FindingDecisions, {
  command: SettleFindings,
  needs: "services.commands",
  args: (decisions) => ({ payload: { decisions } }),
});
const SyncButton = Action.make("SyncDomains", Schema.Null, {
  command: SyncDomains,
  needs: "services.commands",
  args: () => ({}),
});

/** Has the records follow the registrars in one more fact, or in one less. */
const FollowSwitch = Toggle.make(
  "FollowSwitch",
  Schema.Struct({ follows: Schema.Array(DomainFact), fact: DomainFact }),
  ({ fact, follows }, isOn) =>
    SaveSettings.make({
      payload: { followRegistrars: isOn ? Array.union(follows, [fact]) : Array.difference(follows, [fact]) },
    }),
  "settings.change",
);

const Message = UiSchema.TaggedEnum({
  Picked: { id: Schema.String, side: FindingSide },
  Cleared: {},
  Settled: { outcomes: Schema.Array(DomainOutcome) },
});

export const DomainFindings = Html.component({
  name: "DomainFindings",
  props: Schema.Struct({ route: StaffRoute.subset(["DomainFindings"]) }),
  model: Schema.Struct({
    /** What was chosen for some of the differences. The others stay as they are. */
    chosen: Schema.Record(Schema.String, FindingSide),
    /** How it went with those that were settled last. */
    outcomes: Schema.Array(DomainOutcome),
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    findings: {
      query: ListFindings,
      args: ({ props: { route } }) => ({ query: { state: "open" as const, ...route.search } }),
    },
    counts: { query: CountFindings, args: () => ({}) },
  },
})
  .make({
    init: () => ({ chosen: {}, outcomes: [] }),
    update: ($, message) =>
      Message.match(message, {
        Picked: ({ id, side }) => ({ ...$.model, chosen: { ...$.model.chosen, [id]: side } }),
        Cleared: () => ({ ...$.model, chosen: {} }),
        Settled: ({ outcomes }) => ({ chosen: {}, outcomes }),
      }),
    view: (h, { chosen, outcomes }) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, vocabulary } = messages;
      const { sales, titles } = texts;
      const { domains: of, findings: own } = sales;
      const { state = "open", ...search } = h.props.route.search;
      const counts = AsyncResult.value(h.queries.counts);
      const listed = Option.match(AsyncResult.value(h.queries.findings), {
        onNone: () => [],
        onSome: Struct.get("entries"),
      });
      // What was chosen may be settled by now, or in another part of the list.
      const decisions = Array.flatMap(listed, ({ id }) =>
        Option.match(Record.get(chosen, id), { onNone: () => [], onSome: (side) => [{ id, side }] }),
      );
      const mayDecide = state === "open" && visit.may("services.commands");
      const registrars = Option.match(counts, { onNone: () => [], onSome: Struct.get("registrars") });
      const nameOf = (registrar: DomainFinding["registrar"]) =>
        registrar === null ? "" : moduleName(registrar, words.naming);
      const [only] = registrars;
      const isOneOnly = registrars.length === 1 && only !== undefined;

      /** What one of both sides says of it, to choose from as long as nobody has. */
      const sideCell = (side: FindingSide) => (finding: DomainFinding) => {
        const { difference, domain, id, registrar } = finding;
        const said = sidesOf(difference, words)[side === "record" ? "recorded" : "found"];
        const about = side === "registrar" && !isOneOnly ? nameOf(registrar) : "";
        if (!mayDecide || finding.side !== null) {
          return h.span
            .class(finding.side !== null && finding.side !== side && "faint")
            .children(
              finding.side === side ? h.strong(said) : said,
              about !== "" && h.span.class("faint small").children(` ${about}`),
            );
        }
        return Radio(h, words, {
          name: h.id(id),
          label: said,
          about,
          object: format.list([
            side === "record" ? sales.domain.comparison.here : nameOf(registrar),
            vocabulary.domainFact[difference._tag],
            format.host(domain.name),
          ]),
          isChosen: Option.contains(Record.get(chosen, id), side),
          onPick: Message.Picked({ id, side }),
        });
      };

      return Page(h, {
        props: { title: titles.DomainFindings },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                mayDecide &&
                  SettleButton(h, {
                    props: {
                      subject: decisions,
                      label: decisions.length === 0 ? own.apply : own.applyAll(format.number(decisions.length)),
                      look: "main",
                      isOff: decisions.length === 0,
                      success: common.saved,
                    },
                    onEmit: { Done: ({ result }) => Message.Settled({ outcomes: result }) },
                  }),
                decisions.length > 0 && Button(h, { label: common.several.none, onPress: Message.Cleared() }),
                SyncButton(h, { props: { subject: null, label: own.sync, icon: "renew", success: own.synced } }),
              ],
            }),
            Array.some(outcomes, ({ refused }) => refused !== null) && Notice(h, "bad", Outcomes(h, words, outcomes)),
            Loaded(h, words, h.queries.counts, ({ domains, open, settled, syncedAt }) =>
              h.div.class("stack").children(
                Figures(h, [
                  [of.registrar, format.list(Array.map(registrars, nameOf))],
                  [own.lastSync, syncedAt === null ? null : Recent(h, words, syncedAt)],
                  [own.domains, format.number(domains)],
                  [
                    own.differences,
                    open === 0 ? format.number(open) : h.span.class("late").children(format.number(open)),
                  ],
                ]),
                Views(h, own.differences, [
                  {
                    label: own.open,
                    count: format.number(open),
                    href: StaffRoute.DomainFindings.href(),
                    isCurrent: state === "open",
                  },
                  {
                    label: own.settled,
                    count: format.number(settled),
                    href: StaffRoute.DomainFindings.href({ search: { state: "settled" } }),
                    isCurrent: state === "settled",
                  },
                ]),
              ),
            ),
            Loaded(h, words, h.queries.findings, (findings) =>
              h.div.class("stack").children(
                Table(h, words, {
                  rows: findings.entries,
                  key: ({ id }) => id,
                  empty: { text: own.none, add: null },
                  columns: [
                    {
                      name: titles.Domain,
                      cell: ({ customer, domain }) =>
                        h.div.children(
                          DomainLink(h, words, visit, domain),
                          h.div.class("faint small").children(CustomerLink(h, words, visit, customer)),
                        ),
                    },
                    {
                      name: sales.domain.comparison.field,
                      cell: ({ difference }) => vocabulary.domainFact[difference._tag],
                    },
                    { name: sales.domain.comparison.here, cell: sideCell("record") },
                    {
                      name: isOneOnly ? nameOf(only) : of.registrar,
                      cell: sideCell("registrar"),
                    },
                    { name: own.found, cell: ({ foundAt }) => Recent(h, words, foundAt) },
                    state === "open"
                      ? {
                          name: own.toBill,
                          isNumber: true,
                          cell: ({ toBill }: DomainFinding) => (toBill === null ? "–" : format.money(toBill)),
                        }
                      : {
                          name: own.decided,
                          cell: ({ decidedAt }: DomainFinding) => decidedAt !== null && Recent(h, words, decidedAt),
                        },
                  ],
                }),
                Pager(
                  h,
                  search.before,
                  findings,
                  (more) =>
                    StaffRoute.DomainFindings.href({
                      search: { ...(state === "open" ? {} : { state }), ...Struct.omit(search, ["before"]), ...more },
                    }),
                  Option.match(counts, {
                    onNone: () => ({}),
                    onSome: (all) => ({ all: format.number(all[state]) }),
                  }),
                ),
              ),
            ),
            Loaded(h, words, h.queries.counts, ({ follows }) =>
              Part(
                h,
                { title: own.follows },
                SettingLines(
                  h,
                  Array.map(DomainFact.literals, (fact) => ({
                    key: fact,
                    name: vocabulary.domainFact[fact],
                    end: FollowSwitch(h, {
                      key: fact,
                      props: {
                        subject: { fact, follows },
                        id: `follow-${fact}`,
                        isOn: Array.contains(follows, fact),
                        label: vocabulary.domainFact[fact],
                        isBare: true,
                        told: own.turned,
                      },
                    }),
                  })),
                ),
              ),
            ),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListFindings.layer,
      CountFindings.layer,
      SettleFindings.layer,
      SyncDomains.layer,
      SaveSettings.layer,
    ]),
  );
