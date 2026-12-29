/** Where a domain leads, and the certificate of its website, wherever that is. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LookWarnings } from "#components/HostedLook";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Moment, Status } from "#components/Show";
import { CertificateBadge, LeadingBadge } from "#components/Status";
import { Rows } from "#components/Table";
import { Words } from "#components/Words";
import type { DomainLook as Seen } from "#domain/Hosted";
import { DomainId } from "#domain/Ids";

import { commands, queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class GetDomainLook extends UiHttpApi.QueryService<GetDomainLook>()("staff/GetDomainLook", {
  ...queries,
  group: "staffDomains",
  endpoint: "look",
}) {}

class LookAgain extends UiHttpApi.CommandService<LookAgain>()("staff/LookAtDomainAgain", {
  ...commands,
  group: "staffDomains",
  endpoint: "lookAgain",
}) {}

const AgainButton = Action.make("LookAtDomainAgain", DomainId, {
  command: LookAgain,
  needs: "services.commands",
  args: (id) => ({ params: { id } }),
});

/** Those of the name servers that answer, and those that do not. */
const Answering = <M>(h: Html.H<M>, { nameservers, answering }: Seen) =>
  h.div(
    ...Array.map(nameservers ?? [], (server) =>
      h.div.key(server).children(Array.contains(answering ?? [], server) ? server : Status(h, "bad", server)),
    ),
  );

export const DomainLook = Html.component({
  name: "DomainLook",
  props: Schema.Struct({ id: DomainId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { look: { query: GetDomainLook, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { domain, order } = texts.sales;
      const { checks } = order;
      const { look: named } = domain;
      const { hosted: own } = words.messages.registry;
      const look = Option.getOrNull(AsyncResult.value(h.queries.look));
      return Part(
        h,
        {
          title: checks.title,
          more: h.div.class("row-apart").children(
            look !== null && h.span.class("faint small").children(Moment(h, words, look.checkedAt)),
            AgainButton(h, {
              props: { subject: h.props.id, label: named.again, success: named.checked, look: "text" },
            }),
          ),
        },
        Loaded(h, words, h.queries.look, (seen) => {
          if (seen === null) return h.p(own.notYet);
          const {
            addresses,
            answering,
            certificate,
            certificateState,
            leading,
            mailLeading,
            mailServers,
            nameservers,
          } = seen;
          const shown = certificate._tag === "Shown" ? certificate : null;
          const missing = certificate._tag === "Missing" ? certificate : null;
          return h.div.class("stack").children(
            Rows(h, words, {
              key: ({ name }) => name,
              rows: Array.make(
                {
                  name: named.website,
                  value: h.div(...Array.map(addresses ?? [], (address) => h.div.key(address).children(address))),
                  result: leading === null ? null : LeadingBadge(h, words, leading),
                },
                {
                  name: named.mail,
                  value: h.div(...Array.map(mailServers ?? [], (server) => h.div.key(server).children(server))),
                  // Many have their mail elsewhere on purpose.
                  result:
                    mailLeading === null
                      ? null
                      : mailLeading === "elsewhere"
                        ? Status(h, "quiet", words.messages.vocabulary.leading[mailLeading])
                        : LeadingBadge(h, words, mailLeading),
                },
                {
                  name: own.certificate,
                  value: h.div(
                    shown !== null &&
                      h.div(
                        own.until(words.format.day(words.format.dayOf(shown.validUntil))),
                        h.div.class("faint small").children(shown.problem ?? shown.issuer),
                      ),
                    missing !== null &&
                      h.div(
                        words.messages.vocabulary.unread[missing.reason],
                        h.div.class("faint small").children(missing.detail),
                      ),
                  ),
                  result: CertificateBadge(h, words, certificateState),
                },
                ...(answering === null || nameservers === null || Array.isReadonlyArrayEmpty(nameservers)
                  ? []
                  : [
                      {
                        name: domain.nameservers,
                        value: Answering(h, seen),
                        result: Status(
                          h,
                          answering.length === nameservers.length ? "good" : "bad",
                          named.answering(
                            words.format.count(answering.length),
                            words.format.number(nameservers.length),
                          ),
                        ),
                      },
                    ]),
              ),
              columns: [
                { name: checks.check, cell: ({ name }) => name },
                { name: checks.value, cell: ({ value }) => value },
                { name: checks.result, cell: ({ result }) => result },
              ],
            }),
            LookWarnings(h, words, seen),
          );
        }),
      );
    },
  })
  .pipe(Component.provide([GetDomainLook.layer, LookAgain.layer]));
