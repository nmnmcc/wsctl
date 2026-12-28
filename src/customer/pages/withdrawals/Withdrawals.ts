/**
 * The right of private customers to withdraw from a contract: what they can withdraw from, and what they are told of it.
 * Whoever is about to order reads it here as well.
 */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { foreign, Prose } from "#components/Prose";
import { Head, Part } from "#components/Record";
import { Day, Moment, Notice } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { mayAccess } from "#domain/Access";
import type { MadeWithdrawal, OpenContract, WithdrawalTerms } from "#domain/ContractWithdrawals";
import { covers } from "#domain/EuropeanUnion";
import type { Money } from "#domain/Money";
import { purchaseName } from "#localization/Purchases";

import { queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { listing, ListWithdrawals } from "./Queries.ts";

class GetTerms extends UiHttpApi.QueryService<GetTerms>()("customer/GetWithdrawalTerms", {
  ...queries,
  group: "store",
  endpoint: "withdrawalTerms",
}) {}

export const Withdrawals = Html.component({
  name: "Withdrawals",
  props: Schema.Struct({ route: CustomerRoute.subset(["Withdrawals"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    all: { query: ListWithdrawals, args: ({ reads: { visit } }) => listing(visit) },
    terms: {
      query: GetTerms,
      args: ({ reads: { visit } }) => ({ query: { language: visit.reading.language } }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { titles, withdrawals: own } = texts;
      const { format, messages } = words;
      const { reading, session, site } = visit;
      const country = reading.country ?? site.companyCountry;
      const orderLink = ({ id, number }: OpenContract["order"]) =>
        h.a.attr("href", CustomerRoute.Order.href({ params: { id } })).children(own.order(number));

      const contracts = (open: ReadonlyArray<OpenContract>) =>
        Table(h, words, {
          rows: open,
          key: ({ order }) => order.id,
          empty: { text: own.empty, add: null },
          columns: [
            { name: titles.Order, cell: ({ order }) => orderLink(order) },
            {
              name: messages.document.withdrawal.subject,
              cell: ({ parts }) => format.list(Array.map(parts, ({ what }) => purchaseName(words, what))),
            },
            { name: messages.document.day, cell: ({ placedOn }) => Day(h, words, placedOn) },
            { name: own.until, cell: ({ until }) => (until === null ? "–" : Day(h, words, until)) },
            {
              name: null,
              cell: ({ order: { id, number } }) =>
                LinkButton(h, { label: own.link, href: CustomerRoute.Withdrawal.href({ params: { id } }) }).attr(
                  "aria-label",
                  messages.common.about(own.link, own.order(number)),
                ),
            },
          ],
        });

      const statements = (made: Array.NonEmptyReadonlyArray<MadeWithdrawal>) =>
        Part(
          h,
          { title: own.made },
          Table(h, words, {
            rows: made,
            key: ({ id }) => id,
            empty: { add: null },
            columns: [
              {
                name: titles.Order,
                cell: ({ about, order }) => (about === null ? own.order(order) : orderLink(about)),
              },
              { name: messages.document.withdrawal.subject, cell: ({ parts }) => format.list(parts) },
              { name: own.madeAt, cell: ({ madeAt }) => Moment(h, words, madeAt) },
              { name: messages.document.withdrawal.refund, isNumber: true, cell: ({ refund }) => format.money(refund) },
            ],
          }),
        );

      /** What they had paid with a transfer is credit until somebody who may do so says where it is to go. */
      const returned = (amount: Money) =>
        Notice(
          h,
          "info",
          h.div.class("stack").children(
            h.p(h.strong(messages.document.withdrawal.credit), ` · ${format.money(amount)}`),
            LinkButton(h, {
              label: messages.document.withdrawal.toBank,
              href: CustomerRoute.Credit.href({ search: { form: "payout" } }),
            }),
          ),
        );

      /** What holds where they are, or all of it for whoever it does not hold for. */
      const instructions = (terms: ReadonlyArray<WithdrawalTerms>) => {
        const theirs = Array.filter(terms, ({ countries }) => country !== null && covers(countries, country));
        const isElsewhere = Array.isReadonlyArrayEmpty(theirs);
        return (
          Array.isReadonlyArrayNonEmpty(terms) &&
          Part(
            h,
            { title: own.instructions },
            ...Array.map(isElsewhere ? terms : theirs, ({ countries, text }, index) =>
              h.div
                .key(`${index}`)
                .class("card stack")
                .children(
                  isElsewhere &&
                    h.p.class("faint").children(own.countries(format.list(Array.map(countries, format.country)))),
                  h.div.attr("lang", foreign(words, text)).children(Prose(h, text.text)),
                ),
            ),
          )
        );
      };

      return Page(h, {
        props: { title: titles.Withdrawals },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, { title: page.title(h.h1) }),
            session === null
              ? h.div.children(
                  LinkButton(h, {
                    label: own.signIn,
                    look: "main",
                    href: CustomerRoute.SignIn.href({ search: { next: CustomerRoute.Withdrawals.href() } }),
                  }),
                )
              : listing(visit) !== undefined &&
                  Loaded(h, words, h.queries.all, ({ made, open, toBank }) =>
                    h.div
                      .class("stack stack-l")
                      .children(
                        toBank.amount > 0 && mayAccess(session, "billing") && returned(toBank),
                        contracts(open),
                        Array.isReadonlyArrayNonEmpty(made) && statements(made),
                      ),
                  ),
            Option.match(AsyncResult.value(h.queries.terms), { onNone: () => false, onSome: instructions }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListWithdrawals.layer, GetTerms.layer]));
