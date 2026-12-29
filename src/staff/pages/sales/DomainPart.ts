/** One part of what a registrar does for a domain, on a page of its own. */
import { Array, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Contacts } from "#components/domain/Contacts";
import { Forwards } from "#components/domain/Forwards";
import { Hosts } from "#components/domain/Hosts";
import { Leaving } from "#components/domain/Leaving";
import { LoadedPage } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Head, Part } from "#components/Record";
import * as Revealed from "#components/Revealed";
import { Facts } from "#components/Show";
import { DomainBadge } from "#components/Status";
import { Words } from "#components/Words";
import type { StaffDomainView } from "#domain/Domains";
import { DomainId } from "#domain/Ids";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { DomainForms } from "./DomainForms.ts";
import { headOf, HostLines } from "./DomainFrame.ts";
import { DomainRecords } from "./DomainRecords.ts";
import { DomainSettings } from "./DomainRegistry.ts";
import { GetDomain } from "./GetDomain.ts";

class ShowAuthCode extends UiHttpApi.CommandService<ShowAuthCode>()("staff/ShowAuthCode", {
  ...commands,
  group: "staffDomains",
  endpoint: "showAuthCode",
  invalidates: () => [],
}) {}

const TransferCode = Revealed.make("TransferCode", DomainId, {
  command: ShowAuthCode,
  needs: "services.passwords",
  args: (id) => ({ params: { id } }),
  secretOf: ({ code }) => code,
});

const Message = UiSchema.TaggedEnum({ Finished: {} });
const { DomainPart: address } = Router.navigable(StaffRoute);

export const DomainPart = Html.component({
  name: "DomainPart",
  props: Schema.Struct({ route: StaffRoute.subset(["DomainPart"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { domain: { query: GetDomain, args: ({ props }) => ({ params: { id: props.route.params.id } }) } },
})
  .make({
    init: () => null,
    update: { Finished: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { domain: own, handover } = texts.sales;
      const { registry } = words.messages;
      const { params, search } = h.props.route;
      const { part } = params;

      /** The name servers that the domain has, and those below its own name. */
      const servers = ({ actions, id, name, nameservers }: StaffDomainView) =>
        h.div.class("stack stack-l").children(
          Part(
            h,
            {
              title: own.nameservers,
              more:
                Array.contains(actions, "nameservers") &&
                Opening(h, {
                  props: {
                    label: words.messages.common.edit,
                    look: "text",
                    needs: "services.commands",
                    href: StaffRoute.DomainPart.href({ params, search: { form: "nameservers" } }),
                  },
                }),
            },
            Array.isReadonlyArrayNonEmpty(nameservers)
              ? HostLines(h, nameservers)
              : h.p.class("faint").children(words.messages.common.nothing),
          ),
          Array.contains(actions, "hosts") && Hosts(h, { props: { id, name } }),
        );

      const leaving = (domain: StaffDomainView) => {
        const { actions, id, name } = domain;
        return h.div.class("beside").children(
          h.div.class("stack stack-l").children(
            (Array.contains(actions, "authCode") || visit.may("services.passwords")) &&
              Part(
                h,
                { title: own.tabs.leaving },
                Array.contains(actions, "authCode") &&
                  Facts(h, [
                    [
                      own.authCode,
                      TransferCode(h, {
                        props: { id, label: own.showAuthCode, object: own.authCode, nothing: own.mailed },
                      }),
                    ],
                  ]),
                visit.may("services.passwords") &&
                  LinkButton(h, {
                    label: handover.link,
                    href: StaffRoute.Domain.href({ params: { id }, search: { form: "handover" } }),
                  }),
              ),
            Leaving(h, { props: { id, name, actions } }),
          ),
          DomainSettings(h, { props: domain }),
        );
      };

      return LoadedPage(h, words, h.queries.domain, (domain) => {
        const { id, name, status } = domain;
        const host = words.format.host(name);
        const title =
          part === "servers" ? own.nameservers : part === "leaving" ? own.tabs.leaving : registry.part[part];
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
                records: () => DomainRecords(h, { key: part, props: { id, name } }),
                forwards: () => Forwards(h, { key: part, props: { id, name } }),
                servers: () => servers(domain),
                leaving: () => leaving(domain),
              }[part](),
              DomainForms(h, {
                props: { domain, form: search.form ?? null, back: StaffRoute.DomainPart.href({ params }) },
                onEmit: { Finished: () => Message.Finished() },
              }),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([GetDomain.layer, ShowAuthCode.layer]));
