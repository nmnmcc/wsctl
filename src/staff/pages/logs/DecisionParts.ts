/** What plugins have decided: in the list of all, and as a part of the page of a record. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { Recent } from "#components/Show";
import { Rows } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import type { Amount } from "#domain/Amount";
import { DecidedKind, Decision, type DecisionView } from "#domain/Decisions";
import { RecordId } from "#domain/Matter";
import type { Currency } from "#domain/Money";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";

import { queries } from "../../Client.ts";
import { CustomerLink, DomainLink, InvoiceNumber, OrderLink, type Reader, ServiceLink } from "../../Links.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class ListDecisionsOf extends UiHttpApi.QueryService<ListDecisionsOf>()("staff/ListDecisionsOf", {
  ...queries,
  group: "decisions",
  endpoint: "ofRecord",
}) {}

interface Reads {
  readonly words: Wording;
  readonly texts: StaffTexts;
  readonly visit: Reader;
}

/** What it would have been without the plugin, if that can be said, and what it is. */
const comparing = (
  { format }: Wording,
  { decisions: own }: StaffTexts,
  { currency, decision }: Pick<DecisionView, "currency" | "decision">,
) => {
  const money = (amount: Amount) => format.money({ amount, currency: currency satisfies Currency });
  const product = ({ price, setup }: typeof Decision.cases.Product.Type.usual) =>
    setup === 0 ? money(price) : own.withSetup(money(price), money(setup));
  const domain = ({ first, renewal }: typeof Decision.cases.Domain.Type.usual) =>
    own.withRenewal(money(first), money(renewal));
  const waits = ({ until }: typeof Decision.cases.LateFee.Type | typeof Decision.cases.Suspension.Type) => ({
    usual: null,
    decided: own.until(format.day(until)),
  });
  return Decision.match(decision, {
    Product: ({ decided, usual }) => ({ usual: product(usual), decided: product(decided) }),
    Domain: ({ decided, usual }) => ({ usual: domain(usual), decided: domain(decided) }),
    Change: ({ decided, usual }) => ({ usual: money(usual), decided: money(decided) }),
    Cart: ({ amount }) => ({ usual: null, decided: money(amount) }),
    Commission: ({ decided, usual }) => ({ usual: money(usual), decided: money(decided) }),
    LateFee: waits,
    Suspension: waits,
  });
};

/** What something was about: the most particular of the records that it names. */
const AboutLink = <M>(
  h: Html.H<M>,
  { visit, words }: Reads,
  { domain, invoice, order, service }: Pick<DecisionView, "domain" | "invoice" | "order" | "service">,
) => {
  if (service !== null) return ServiceLink(h, words, visit, service);
  if (domain !== null) return DomainLink(h, words, visit, domain);
  if (invoice !== null) return InvoiceNumber(h, words, visit, invoice);
  return order === null ? null : OrderLink(h, visit, order);
};

/** Decisions with who has made each and why. On the page of a record nobody has to be told whose it is. */
export const DecisionRows = <M>(
  h: Html.H<M>,
  reads: Reads,
  { isOfOne, rows }: { readonly rows: Array.NonEmptyReadonlyArray<DecisionView>; readonly isOfOne: boolean },
) => {
  const { texts, visit, words } = reads;
  const { decisions: own } = texts;
  return Rows(h, words, {
    rows,
    key: ({ id }) => id,
    columns: [
      {
        name: own.what,
        cell: ({ decision, reason }) =>
          h.div.children(own.points[decision._tag], h.div.class("faint small").children(words.translate(reason))),
      },
      {
        name: own.about,
        cell: (one) =>
          h.div.children(
            AboutLink(h, reads, one),
            !isOfOne && h.div.class("small").children(CustomerLink(h, words, visit, one.customer)),
          ),
      },
      { name: own.plugin, cell: ({ by }) => moduleName(by, words.naming) },
      {
        name: own.decided,
        isNumber: true,
        cell: (one) => {
          const { decided, usual } = comparing(words, texts, one);
          return h.div.children(decided, usual !== null && h.div.class("faint small").children(own.instead(usual)));
        },
      },
      { name: texts.logs.when, isNumber: true, isShort: true, cell: ({ createdAt }) => Recent(h, words, createdAt) },
    ],
  });
};

/** What plugins have decided about a record. Nothing stands there as long as they have not. */
export const DecisionsOf = Html.component({
  name: "DecisionsOf",
  props: Schema.Struct({ kind: DecidedKind, id: RecordId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { decisions: { query: ListDecisionsOf, args: ({ props }) => ({ params: props }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const rows = Option.getOrElse(AsyncResult.value(h.queries.decisions), () => []);
      return Array.isReadonlyArrayNonEmpty(rows)
        ? Part(h, { title: h.reads.texts.decisions.by }, DecisionRows(h, h.reads, { rows, isOfOne: true }))
        : h.div();
    },
  })
  .pipe(Component.provide(ListDecisionsOf.layer));
