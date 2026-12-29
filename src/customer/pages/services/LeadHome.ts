/**
 * What is done about a website whose domain leads elsewhere: its records are put back where they are kept here, and are
 * changed elsewhere otherwise.
 */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import { Words } from "#components/Words";
import { DomainId } from "#domain/Ids";
import { leadingHome } from "#domain/SiteLeads";
import { HostName } from "#domain/Text";
import { ZoneChange } from "#domain/Zone";

import { ReadHistory } from "../../History.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { GetRecords } from "../domains/Queries.ts";
import { ChangeRecords } from "../domains/RecordForm.ts";
import { Versions } from "../domains/Versions.ts";

const RestoreButton = Action.make("LeadHome", Schema.Struct({ id: DomainId, change: ZoneChange }), {
  command: ChangeRecords,
  args: ({ change, id }) => ({ params: { id }, payload: change }),
});

const props = Schema.Struct({
  /** The registration of the domain. */
  id: DomainId,
  name: HostName,
  /** The address of the server of its website. */
  address: Schema.String,
});

export const LeadHome = Html.component({
  name: "LeadHomeButton",
  props,
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { zone: { query: GetRecords, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { checks: own } = texts.services;
      const { address, id, name } = h.props;
      const zone = Option.getOrNull(AsyncResult.value(h.queries.zone));
      const change =
        zone !== null && zone.isServed && zone.records !== null ? leadingHome(zone.records, name, address) : null;
      return change !== null && Array.isReadonlyArrayNonEmpty(change.added)
        ? RestoreButton(h, {
            props: {
              subject: { id, change },
              label: own.restore,
              look: "main",
              doubt: {
                question: own.restore,
                consequence: texts.domains.dns.versions.consequence(
                  format.number(change.added.length),
                  format.number(change.removed.length),
                ),
              },
              success: messages.registry.records.saved,
            },
          })
        : LinkButton(h, {
            label: texts.domains.servers.change,
            href: CustomerRoute.DomainServers.href({ params: { name } }),
            look: "main",
          });
    },
  })
  .pipe(Component.provide([GetRecords.layer, ChangeRecords.layer]));

/** What became of the records of the domain lately, each change with the way back. */
export const RecordChanges = Html.component({
  name: "RecordChanges",
  props: Schema.Struct({ id: DomainId }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    zone: { query: GetRecords, args: ({ props: { id } }) => ({ params: { id } }) },
    history: {
      query: ReadHistory,
      args: ({ props: { id } }) => ({ query: { about: id, kind: "ZoneChanged" as const } }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const records = Option.getOrNull(AsyncResult.value(h.queries.zone))?.records ?? null;
      const entries = Option.getOrNull(AsyncResult.value(h.queries.history))?.entries ?? [];
      return h.div
        .attr("aria-live", "polite")
        .children(
          records !== null &&
            Array.isReadonlyArrayNonEmpty(entries) &&
            Versions(h, { props: { id: h.props.id, records, entries } }),
        );
    },
  })
  .pipe(Component.provide([GetRecords.layer, ReadHistory.layer]));
