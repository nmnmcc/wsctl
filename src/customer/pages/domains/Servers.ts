/** The name servers of a domain, as its customer chooses them. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { DownloadButton } from "#components/Button";
import { Delegating } from "#components/domain/Delegating";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Words } from "#components/Words";
import { OwnDomainView } from "#domain/OwnDomains";
import { isLiveDomain } from "#domain/Vocabulary";

import { addresses } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { hrefOf, visit as going } from "./Address.ts";
import { Tabs } from "./Frame.ts";
import { GetDomainLook, GetInformation } from "./Queries.ts";
import { rightsOf } from "./Rights.ts";

const Message = UiSchema.TaggedEnum({ Saved: {} });

export const Servers = Html.component({
  name: "Servers",
  props: Schema.Struct({ domain: OwnDomainView }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    information: {
      query: GetInformation,
      // Where there is no registrar, nobody could tell.
      args: ({ props: { domain }, reads: { visit } }) =>
        rightsOf(visit, domain).can("lock") && isLiveDomain(domain.status) ? { params: { id: domain.id } } : undefined,
    },
    look: {
      query: GetDomainLook,
      args: ({ props: { domain }, reads: { visit } }) =>
        visit.site.looksAtDomains ? { params: { id: domain.id } } : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: {
      Saved: ($) => {
        const { name, status } = $.props.domain;
        return $.run((isLiveDomain(status) ? going(name, "dns") : going(name)).pipe(Command.asNoop));
      },
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { servers: own } = words.messages.registry;
      const { domain } = h.props;
      const { hostNameservers, id, name, nameservers } = domain;
      const rights = rightsOf(visit, domain);

      const told = Option.map(AsyncResult.value(h.queries.information), (all) => all.nameservers);
      const seen = Option.map(AsyncResult.value(h.queries.look), (look) => look?.nameservers ?? []);
      const known = Option.getOrElse(
        Array.findFirst([...Option.toArray(told), nameservers, ...Option.toArray(seen)], Array.isReadonlyArrayNonEmpty),
        () => [],
      );

      return Page(h, {
        props: {
          title: own.title,
          headTitle: words.messages.common.about(own.title, words.format.host(name)),
          isPrivate: true,
        },
        view: (page) =>
          h.article.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                rights.can("records") &&
                  DownloadButton(h, visit.site, {
                    label: words.messages.registry.zone.export,
                    path: addresses.domains.zoneFile({ params: { id } }),
                  }),
              ],
            }),
            Tabs(h, words, texts, rights, domain, "dns"),
            Delegating(h, {
              props: {
                id,
                nameservers: known,
                hostNameservers,
                host: visit.site.companyName,
                keepsRecords: rights.can("records"),
                back: isLiveDomain(domain.status) ? hrefOf(name, "dns") : hrefOf(name),
              },
              onEmit: { Saved: () => Message.Saved() },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([GetInformation.layer, GetDomainLook.layer]));
