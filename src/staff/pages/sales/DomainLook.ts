/** Where a domain leads, and the certificate of its website, wherever that is. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { LookWarnings } from "#components/HostedLook";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Moment } from "#components/Show";
import { CertificateBadge, LeadingBadge } from "#components/Status";
import { Rows } from "#components/Table";
import { Words } from "#components/Words";
import { DomainId } from "#domain/Ids";

import { queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class GetDomainLook extends UiHttpApi.QueryService<GetDomainLook>()("staff/GetDomainLook", {
  ...queries,
  group: "staffDomains",
  endpoint: "look",
}) {}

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
      const { checks } = texts.sales.order;
      const { hosted: own } = words.messages.registry;
      const look = Option.getOrNull(AsyncResult.value(h.queries.look));
      return Part(
        h,
        {
          title: checks.title,
          more: look !== null && h.span.class("faint small").children(Moment(h, words, look.checkedAt)),
        },
        Loaded(h, words, h.queries.look, (seen) => {
          if (seen === null) return h.p(own.notYet);
          const { addresses, certificate, certificateState, leading } = seen;
          const shown = certificate._tag === "Shown" ? certificate : null;
          const missing = certificate._tag === "Missing" ? certificate : null;
          return h.div.class("stack").children(
            Rows(h, words, {
              key: ({ name }) => name,
              rows: Array.make(
                {
                  name: own.leads,
                  value: h.div(...Array.map(addresses ?? [], (address) => h.div.key(address).children(address))),
                  result: leading === null ? null : LeadingBadge(h, words, leading),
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
  .pipe(Component.provide(GetDomainLook.layer));
