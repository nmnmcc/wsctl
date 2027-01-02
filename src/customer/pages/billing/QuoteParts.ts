/** What a quote says to whoever it is for, and what comes of it once it is accepted. Both are the same without an account. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { OrderedWith } from "#components/OrderedWith";
import { PartyLines } from "#components/PartyLines";
import { Prose } from "#components/Prose";
import { QuoteLines } from "#components/QuoteLines";
import { QuoteSteps } from "#components/QuoteSteps";
import { Figures, Part } from "#components/Record";
import { Day, Facts } from "#components/Show";
import { Table } from "#components/Table";
import { TermsAccepted } from "#components/TermsAccepted";
import type { Wording } from "#components/Words";
import * as CalendarDate from "#domain/CalendarDate";
import type { QuoteView } from "#domain/Quotes";
import { Rate, whole } from "#domain/Rate";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { CustomerRoute } from "../../routes.ts";

export const QuoteFigures = <M>(
  h: Html.H<M>,
  words: Wording,
  { billing: { quotes: own } }: CustomerTexts,
  { currency, number, sentOn, total, validUntil, version }: QuoteView,
) => {
  const { format, messages } = words;
  return Figures(h, [
    [own.number, number],
    [own.sentOn, sentOn === null ? null : Day(h, words, sentOn)],
    [messages.document.validUntil, Day(h, words, validUntil)],
    [own.version, format.number(version)],
    [messages.document.total, format.money({ amount: total, currency })],
  ]);
};

/** Who offers it to whom, how it is paid, and what it has become. */
export const QuoteDetails = <M>(
  h: Html.H<M>,
  words: Wording,
  { billing: { invoice, quotes: own }, titles }: CustomerTexts,
  { acceptedTerms, buyer, contact, deposit, invoices, seller }: QuoteView,
) => {
  const { format, messages } = words;
  const { document } = messages;
  return Part(
    h,
    { title: own.details },
    Facts(h, [
      [own.contact, contact],
      [
        own.payment,
        deposit === null
          ? own.atOnce
          : h.div(
              h.div(document.deposit(format.rate(deposit.share))),
              h.div(document.rest(format.count(deposit.restAfter))),
            ),
      ],
      [document.billTo, PartyLines(h, words, buyer)],
      [invoice.issuer, PartyLines(h, words, seller)],
      [messages.terms.title, TermsAccepted(h, words, acceptedTerms)],
      [
        titles.Invoices,
        Array.isReadonlyArrayEmpty(invoices)
          ? null
          : h.div.class("row").children(
              ...Array.map(invoices, ({ id, number }) =>
                h.a
                  .key(id)
                  .attr("href", CustomerRoute.Invoice.href({ params: { id } }))
                  .children(number ?? titles.Invoice),
              ),
            ),
      ],
    ]),
  );
};

/** What is offered, one part below the other. */
export const quoteContents = <M>(
  h: Html.H<M>,
  words: Wording,
  { billing: { quotes: own } }: CustomerTexts,
  quote: QuoteView,
) => {
  const { document } = words.messages;
  const { introduction, notes, steps } = quote;
  return [
    introduction !== "" && Part(h, { title: own.about }, Prose(h, introduction)),
    Part(h, { title: own.items }, QuoteLines(h, words, quote)),
    OrderedWith(h, words, quote),
    Array.isReadonlyArrayNonEmpty(steps) && Part(h, { title: document.steps }, QuoteSteps(h, words, steps)),
    notes !== "" && Part(h, { title: document.notes }, h.p.class("written").children(notes)),
  ] as const;
};

/** The invoices that come of it once it is accepted, the one that is due first before the other. */
export const comingInvoices = (
  { billing: { quotes: own }, titles }: CustomerTexts,
  { deposit, dueOn, total }: QuoteView,
) =>
  deposit === null
    ? [{ name: titles.Invoice, share: Rate.make(whole), day: dueOn, amount: total }]
    : [
        { name: own.deposit, share: deposit.share, day: dueOn, amount: deposit.now },
        {
          name: own.rest,
          share: Rate.make(whole - deposit.share),
          day: CalendarDate.addDays(dueOn, deposit.restAfter),
          amount: deposit.rest,
        },
      ];

export const ComingInvoices = <M>(h: Html.H<M>, words: Wording, texts: CustomerTexts, quote: QuoteView) => {
  const { format, messages } = words;
  const { document } = messages;
  const { currency, total } = quote;
  return Table(h, words, {
    rows: comingInvoices(texts, quote),
    key: ({ name }) => name,
    empty: { add: null },
    columns: [
      { name: texts.titles.Invoice, cell: ({ name }) => name },
      { name: texts.billing.quotes.share, cell: ({ share }) => format.rate(share) },
      { name: document.dueOn, cell: ({ day }) => Day(h, words, day) },
      { name: document.amount, isNumber: true, cell: ({ amount }) => format.money({ amount, currency }) },
    ],
    sums: [{ label: document.total, value: format.money({ amount: total, currency }), isTotal: true }],
  });
};
