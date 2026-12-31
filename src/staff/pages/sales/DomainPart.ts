/** One part of what a registrar does for a domain, on a page of its own. */
import { Array, Schema, Struct } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Contacts } from "#components/domain/Contacts";
import { Delegating } from "#components/domain/Delegating";
import { Hosts } from "#components/domain/Hosts";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head, Part } from "#components/Record";
import { DomainBadge } from "#components/Status";
import { Words } from "#components/Words";
import type { StaffDomainView } from "#domain/Domains";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { headOf, HostLines } from "./DomainFrame.ts";
import { DomainRecords } from "./DomainRecords.ts";
import { GetDomain } from "./GetDomain.ts";
import { LeavingDomain } from "./LeavingDomain.ts";

export const DomainPart = Html.component({
  name: "DomainPart",
  props: Schema.Struct({ route: StaffRoute.subset(["DomainPart"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { domain: { query: GetDomain, args: ({ props }) => ({ params: { id: props.route.params.id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { domain: own } = texts.sales;
      const { registry } = words.messages;
      const {
        params: { part },
        search,
      } = h.props.route;

      /** The name servers that the domain has, and those below its own name. */
      const servers = ({ actions, customer, hostNameservers, id, name, nameservers }: StaffDomainView) =>
        h.div.class("stack stack-l").children(
          Array.contains(actions, "nameservers") && visit.may("services.commands")
            ? Delegating(h, {
                props: {
                  id,
                  nameservers,
                  hostNameservers,
                  host: visit.site.companyName,
                  keepsRecords: Array.contains(actions, "records"),
                  back: StaffRoute.Domain.href({ params: { id } }),
                },
              })
            : Part(
                h,
                { title: own.nameservers },
                Array.isReadonlyArrayNonEmpty(nameservers)
                  ? HostLines(h, nameservers)
                  : h.p.class("faint").children(words.messages.common.nothing),
              ),
          Array.contains(actions, "hosts") &&
            Hosts(h, {
              props: {
                id,
                name,
                isMain: false,
                listAt: `${StaffRoute.Domains.href({ search: { customerId: customer.id } })}&nameserver=`,
              },
            }),
        );

      return LoadedPage(h, words, h.queries.domain, (domain) => {
        const { id, name, status } = domain;
        const host = words.format.host(name);
        const title =
          part === "servers"
            ? own.nameservers
            : part === "leaving"
              ? own.tabs.leaving
              : part === "records"
                ? own.tabs.dns
                : registry.part[part];
        const { views, notices, ...head } = headOf(h, domain, part);
        return Page(h, {
          props: { title: `${title} · ${host}`, isPrivate: true },
          view: () =>
            h.article.class("stack stack-l").children(
              Head(h, { title: h.h1(host), state: DomainBadge(h, words, status), ...head }),
              views,
              ...notices,
              {
                contacts: () => Contacts(h, { key: part, props: { id, beside: [] } }),
                records: () =>
                  DomainRecords(h, {
                    key: part,
                    props: {
                      ...Struct.pick(domain, ["actions", "extras", "extrasLeft", "id", "mailServer", "name"]),
                      isImporting: search.form === "import",
                    },
                  }),
                servers: () => servers(domain),
                leaving: () => LeavingDomain(h, { key: part, props: { domain } }),
              }[part](),
            ),
        });
      });
    },
  })
  .pipe(Component.provide(GetDomain.layer));
