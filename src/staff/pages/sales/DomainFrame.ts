/** What the pages of one domain have in common: its name and state, what is done with it at once, and the ways to each other. */
import { Array, Schema, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Verification } from "#components/domain/Verification";
import * as More from "#components/More";
import { Views, Within } from "#components/Views";
import { Words } from "#components/Words";
import { StaffDomainView } from "#domain/Domains";
import { DomainId } from "#domain/Ids";
import { DomainJob } from "#domain/Job";
import { isLiveDomain } from "#domain/Vocabulary";

import { commands } from "../../Client.ts";
import { Sticking } from "../../CustomerBar.ts";
import { StaffDomainPart, StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListWatched, watchEntryOf, watching, WatchRecord } from "../../Watch.ts";

export class WorkAtRegistrar extends UiHttpApi.CommandService<WorkAtRegistrar>()("staff/WorkAtRegistrar", {
  ...commands,
  group: "staffDomains",
  endpoint: "work",
}) {}
class RemoveDomain extends UiHttpApi.CommandService<RemoveDomain>()("staff/RemoveDomain", {
  ...commands,
  group: "staffDomains",
  endpoint: "removeRecord",
}) {}

export const WorkButton = Action.make("WorkButton", Schema.Struct({ id: DomainId, work: DomainJob }), {
  command: WorkAtRegistrar,
  needs: "services.commands",
  args: ({ id, work }) => ({ params: { id }, payload: { work } }),
});

const Deeds = More.make("DomainDeeds", DomainId, {
  ...watching((id: DomainId) => ({ _tag: "Domain", id })),
  remove: More.doing({
    command: RemoveDomain,
    args: (id: DomainId) => ({ params: { id } }),
    backTo: () => StaffRoute.Domains.href(),
  }),
});

/** What the registrar charges for, and nobody can take back. A domain has one of them at a time. */
const ordered = ["register", "transfer", "renew"] as const;

export const DomainActions = Html.component({
  name: "DomainActions",
  props: Schema.Struct({
    ...Struct.pick(StaffDomainView.fields, ["actions", "id", "left", "name", "status"]),
    /** Whether one of them stands out. Where the page has a form, that is what it is there for. */
    isMain: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { watched: { query: ListWatched, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common } = words.messages;
      const { domain: own, handover, record, whois } = texts.sales;
      const { actions, id, left, status } = h.props;
      const name = words.format.host(h.props.name);
      const params = { id };
      const isLive = isLiveDomain(status);
      const asking = (form: "done" | "handover" | "recall") => StaffRoute.Domain.href({ params, search: { form } });
      return h.div.class("actions").children(
        ...Array.map(
          Array.filter(ordered, (work) => Array.contains(actions, work)),
          (work) =>
            WorkButton(h, {
              key: work,
              props: {
                subject: { id, work },
                label: own[work],
                look: h.props.isMain ? "main" : "side",
                doubt: { question: own.workQuestion[work](name), consequence: own.charged },
              },
            }),
        ),
        Array.contains(actions, "sync") &&
          WorkButton(h, {
            key: "sync",
            props: { subject: { id, work: "sync" }, label: own.sync, success: own.synced },
          }),
        Deeds(h, {
          props: {
            subject: id,
            shown: Array.isReadonlyArrayEmpty(actions) ? 2 : 0,
            entries: [
              left !== null &&
                visit.may("services.commands") && {
                  label: own.recorded[left],
                  icon: "check",
                  href: asking("done"),
                },
              Array.contains(actions, "recall") &&
                visit.may("services.commands") && { label: own.recall.title, icon: "close", href: asking("recall") },
              visit.may("services.change") && {
                label: common.edit,
                icon: "edit",
                href: StaffRoute.EditDomain.href({ params }),
              },
              visit.sees("NewMail") && {
                label: texts.customers.customer.write,
                icon: "mail",
                href: StaffRoute.NewMail.href({ search: { domain: id } }),
              },
              visit.sees("Whois") && {
                label: whois.record,
                icon: "search",
                href: StaffRoute.Whois.href({ search: { name: h.props.name } }),
              },
              watchEntryOf(texts, h.queries.watched, id),
              isLive &&
                visit.may("services.passwords") && {
                  label: handover.link,
                  icon: "team",
                  href: asking("handover"),
                },
              !isLive &&
                status !== "pending" && {
                  name: "remove",
                  label: record.remove,
                  icon: "delete",
                  isBad: true,
                  doubt: { question: record.question(name), consequence: record.consequence },
                },
            ],
          },
        }),
      );
    },
  })
  .pipe(Component.provide([ListWatched.layer, WatchRecord.layer, WorkAtRegistrar.layer, RemoveDomain.layer]));

/** The name servers of a domain, one below the other. */
export const HostLines = <M>(h: Html.H<M>, hosts: Array.NonEmptyReadonlyArray<string>) =>
  h.ul.class("lines").children(...Array.map(hosts, (host) => h.li.key(host).children(h.code(host))));

/** The pages below each tab, with what the registrar has to do for a domain so that they are there. */
const tabs = {
  dns: { records: ["records"], forwards: ["forwards"] },
  servers: { servers: ["nameservers", "hosts"] },
  contacts: { contacts: ["contacts"] },
  leaving: { leaving: ["lock", "unlock", "authCode", "release", "removal"] },
} as const satisfies Readonly<
  Record<string, Partial<Readonly<Record<StaffDomainPart, ReadonlyArray<StaffDomainView["actions"][number]>>>>>
>;

/** The ways between the pages of a domain. A domain without a registrar has only one. */
export const DomainViews = Html.component({
  name: "DomainViews",
  props: Schema.Struct({
    ...Struct.pick(StaffDomainView.fields, ["actions", "id", "name"]),
    current: Schema.NullOr(StaffDomainPart),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { texts, words } = h.reads;
    const { actions, current, id, name } = h.props;
    const { part: parts } = words.messages.registry;
    const { nameservers, tabs: own } = texts.sales.domain;
    const params = { id };
    const names = { dns: own.dns, servers: nameservers, contacts: parts.contacts, leaving: own.leaving };
    const label = words.format.host(name);
    const hrefOf = (part: StaffDomainPart) => StaffRoute.DomainPart.href({ params: { id, part } });
    const there = Array.flatMap(Struct.keys(tabs), (tab) => {
      const pages: Partial<Readonly<Record<StaffDomainPart, ReadonlyArray<string>>>> = tabs[tab];
      const open = Array.filter(StaffDomainPart.literals, (part) =>
        Array.some(pages[part] ?? [], (action) => Array.some(actions, (one) => one === action)),
      );
      return Array.isReadonlyArrayNonEmpty(open) ? [{ tab, open }] : [];
    });
    const isIn = (open: ReadonlyArray<StaffDomainPart>) => current !== null && Array.contains(open, current);
    const beside = Array.flatMap(there, ({ open }) => (isIn(open) ? open : []));
    return h.div.class("stack").children(
      Array.isReadonlyArrayNonEmpty(there) &&
        Views(h, label, [
          {
            label: texts.customers.views.overview,
            href: StaffRoute.Domain.href({ params }),
            isCurrent: current === null,
          },
          ...Array.map(there, ({ open, tab }) => ({
            label: names[tab],
            href: hrefOf(open[0]),
            isCurrent: isIn(open),
          })),
        ]),
      beside.length > 1 &&
        Within(
          h,
          label,
          Array.map(beside, (part) => ({
            label: part === "forwards" ? parts.forwards : parts.records,
            href: hrefOf(part),
            isCurrent: part === current,
          })),
        ),
    );
  },
});

/** The top of each of them. */
export const headOf = <M>(h: Html.H<M>, domain: StaffDomainView, current: StaffDomainPart | null) => ({
  actions: [
    DomainActions(h, {
      props: { ...Struct.pick(domain, ["actions", "id", "left", "name", "status"]), isMain: current === null },
    }),
  ],
  views: DomainViews(h, { props: { ...Struct.pick(domain, ["actions", "id", "name"]), current } }),
  notices: [
    Sticking(h, domain.customer.id),
    Array.contains(domain.actions, "verification") &&
      Verification(h, { props: { id: domain.id, email: domain.registrant.email } }),
  ],
});
