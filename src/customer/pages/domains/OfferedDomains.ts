/** The domains of other customers that whoever is signed in can take over, and in front of the page what one of them costs. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Breaking, Day, Facts, Notice } from "#components/Show";
import { Finish } from "#components/Submission";
import { Rows } from "#components/Table";
import { Words } from "#components/Words";
import { type CustomerNeed, mayAccess } from "#domain/Access";
import { DomainTerms, type OfferedDomain } from "#domain/DomainOffers";
import { DomainId } from "#domain/Ids";
import { HostName } from "#domain/Text";
import { priceWithTerm } from "#localization/Priced";

import { commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const group = "domains";

class ListOffered extends UiHttpApi.QueryService<ListOffered>()("customer/ListOffered", {
  ...queries,
  group,
  endpoint: "offered",
}) {}
class TakeDomain extends UiHttpApi.CommandService<TakeDomain>()("customer/TakeDomain", {
  ...commands,
  group,
  endpoint: "takeOver",
}) {}
class DeclineDomain extends UiHttpApi.CommandService<DeclineDomain>()("customer/DeclineDomain", {
  ...commands,
  group,
  endpoint: "declineOffer",
}) {}

const TakeDomainButton = Action.make(
  "TakeDomainButton",
  Schema.Struct({ id: DomainId, name: HostName, terms: DomainTerms }),
  {
    command: TakeDomain,
    args: ({ id, terms }) => ({ params: { id }, payload: terms }),
    backTo: ({ name }) => CustomerRoute.Domain.href({ params: { name } }),
  },
);
const DeclineButton = Action.make("DeclineDomainButton", DomainId, {
  command: DeclineDomain,
  args: (id) => ({ params: { id } }),
  backTo: () => CustomerRoute.Domains.href(),
});

export const OfferedDomains = Html.component({
  name: "OfferedDomains",
  props: Schema.Struct({
    /** The one that is looked at. Left out on a page in front of which none opens. */
    offer: Schema.optionalKey(Schema.NullOr(DomainId)),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    offered: {
      query: ListOffered,
      args: ({ reads: { visit } }) => (visit.session !== null && mayAccess(visit.session, "orders") ? {} : undefined),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format } = words;
      const { offered: own, overview } = texts.domains;
      const { products } = texts;
      const { offer } = h.props;
      const back = CustomerRoute.Domains.href();
      const { person, session } = visit;

      const priceOf = ({ renewal, years }: DomainTerms) => priceWithTerm(words, renewal, years);

      const may = (needed: CustomerNeed) => session !== null && mayAccess(session, needed);
      const about = ({ currency, expiresOn, giver, id, name, terms, until }: OfferedDomain) => {
        const host = format.host(name);
        const decline = DeclineButton(h, {
          props: {
            subject: id,
            label: own.decline,
            doubt: { question: own.declineQuestion(host), consequence: own.declineConsequence },
          },
        });
        const facts = [
          [own.giver, giver],
          [own.into, session?.name ?? null],
          [overview.expires, expiresOn === null ? null : Day(h, words, expiresOn)],
          [own.until, Day(h, words, until)],
        ] as const;
        if (terms === null) {
          return h.div.class("stack").children(
            Facts(h, facts),
            Notice(
              h,
              "warn",
              h.p(own.onlyIn(currency)),
              may("support") &&
                LinkButton(h, {
                  label: texts.titles.NewTicket,
                  href: CustomerRoute.NewTicket.href({ search: { subject: host } }),
                }),
            ),
            h.div.class("finish").children(decline),
          );
        }
        const accept = TakeDomainButton(h, {
          props: { subject: { id, name, terms }, label: own.accept, look: "main" },
        });
        return h.div
          .class("stack")
          .children(
            Facts(h, [
              ...facts,
              [own.renewal, priceOf(terms)],
              [own.from, Day(h, words, terms.from)],
              [texts.renewals.automatic, terms.isAutomatic ? products.on : products.off],
            ]),
            h.p.class("faint").children(own.registrant),
            h.div.class("finish").children(accept, decline),
          );
      };
      const found = Option.flatMap(
        AsyncResult.value(h.queries.offered),
        Array.findFirst(({ id }) => id === offer),
      );
      const titled = Option.match(found, { onNone: () => own.title, onSome: ({ name }) => format.host(name) });

      return h.div.class("as-is").children(
        Option.match(Option.filter(AsyncResult.value(h.queries.offered), Array.isReadonlyArrayNonEmpty), {
          onNone: () => null,
          onSome: (all) =>
            Part(
              h,
              { title: own.title },
              Rows(h, words, {
                rows: all,
                key: Struct.get("id"),
                columns: [
                  {
                    name: products.name,
                    cell: ({ id, name }) =>
                      h.a
                        .attr("href", CustomerRoute.Domains.href({ search: { offer: id } }))
                        .children(Breaking(h, format.host(name))),
                  },
                  { name: own.giver, cell: Struct.get("giver") },
                  { name: own.until, cell: ({ until }) => Day(h, words, until) },
                ],
              }),
            ),
        }),
        offer !== undefined &&
          Front(h, {
            props: { title: offer === null ? null : titled, name: "offer" },
            slots: {
              form:
                offer !== null &&
                Loaded(h, words, h.queries.offered, () =>
                  Option.match(found, {
                    onNone: () =>
                      h.div
                        .class("stack")
                        .children(person !== null && h.p(own.none(person.email)), Finish(h, words, back, null)),
                    onSome: about,
                  }),
                ),
            },
          }),
      );
    },
  })
  .pipe(Component.provide([ListOffered.layer, TakeDomain.layer, DeclineDomain.layer]));
