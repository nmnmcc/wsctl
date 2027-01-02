/** A quote, which the customer accepts, declines, or wants to have changed. */
import { Array, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { DownloadButton, LinkButton } from "#components/Button";
import { Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { QuoteMessages } from "#components/QuoteMessages";
import { Detail, Part } from "#components/Record";
import { Status } from "#components/Show";
import { Words } from "#components/Words";
import { mayAccess } from "#domain/Access";
import { InvoiceId, QuoteId } from "#domain/Ids";
import { placesOrder, type QuoteView } from "#domain/Quotes";
import { addressIn } from "#domain/Site";

import { addresses, aside, commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { AcceptQuote } from "./AcceptQuote.ts";
import { ChangeQuote } from "./ChangeQuote.ts";
import { Payment } from "./PayNow.ts";
import { QuoteDetails, QuoteFigures, quoteContents } from "./QuoteParts.ts";
import { QuoteReply } from "./QuoteReply.ts";
import { QuoteState } from "./QuoteState.ts";

class GetQuote extends UiHttpApi.QueryService<GetQuote>()("customer/GetQuote", {
  ...queries,
  group: "quotes",
  endpoint: "get",
}) {}
class OpenQuote extends UiHttpApi.CommandService<OpenQuote>()("customer/OpenQuote", {
  ...aside,
  group: "quotes",
  endpoint: "open",
}) {}
class DeclineQuote extends UiHttpApi.CommandService<DeclineQuote>()("customer/DeclineQuote", {
  ...commands,
  group: "quotes",
  endpoint: "decline",
}) {}
class AskAgain extends UiHttpApi.CommandService<AskAgain>()("customer/AskAgain", {
  ...commands,
  group: "quotes",
  endpoint: "askAgain",
}) {}

const DeclineButton = Action.make("DeclineButton", QuoteId, {
  command: DeclineQuote,
  args: (id) => ({ params: { id } }),
});
const AskAgainButton = Action.make("AskAgainButton", QuoteId, {
  command: AskAgain,
  args: (id) => ({ params: { id } }),
});

/** It only leads to the form in front of the page, so it needs nothing itself. */
const QuoteMenu = More.make<QuoteId, string, Readonly<Record<string, never>>>("QuoteMenu", QuoteId, {});

const Message = UiSchema.TaggedEnum({ Accepted: { invoice: InvoiceId, payment: Payment }, Asked: {}, Noted: {} });

const { Invoice: invoicePage, Quote: address } = Router.navigable(CustomerRoute);

export const Quote = Html.component({
  name: "Quote",
  props: Schema.Struct({ route: CustomerRoute.subset(["Quote"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { quote: { query: GetQuote, args: ({ props }) => ({ params: props.route.params }) } },
})
  .make({
    // A browser that shows it counts, and not whoever only asks for the address.
    init: ($) =>
      $.set(null).run(
        OpenQuote.make({ params: $.props.route.params }).pipe(
          // It is for the operator, so its reader does not have to know whether that worked.
          Command.match({ onSuccess: () => Message.Noted(), onFailure: () => Message.Noted() }),
          Command.skipOnRestore,
        ),
      ),
    update: {
      Noted: ($) => $.model,
      // Its invoice is there only now. It says what came of the payment, or is paid there.
      Accepted: ($, { invoice, payment }) =>
        $.run(
          invoicePage
            .push({
              params: { id: invoice },
              search: payment === "none" ? { form: "pay" } : payment === "paid" ? {} : { payment },
            })
            .pipe(Command.asNoop),
        ),
      Asked: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { quotes: own } = texts.billing;
      const { form } = h.props.route.search;

      /** Whether whoever looks may accept it, which may place an order. */
      const mayAccept = (quote: QuoteView) =>
        !placesOrder(quote) || (visit.session !== null && mayAccess(visit.session, "orders"));

      /** What the customer can still do about it. */
      const answers = (quote: QuoteView) => {
        const { id, isAsked, isExpired, order, stage } = quote;
        return stage === "accepted"
          ? []
          : stage === "delivered" && !isExpired
            ? ([
                mayAccept(quote) &&
                  LinkButton(h, {
                    label: own.accept,
                    look: "main",
                    href: CustomerRoute.Quote.href({ params: { id }, search: { form: "accept" } }),
                  }),
                DeclineButton(h, {
                  props: {
                    subject: id,
                    label: own.decline,
                    doubt: { question: own.declineQuestion, consequence: own.declineConsequence },
                  },
                }),
              ] as const)
            : // Nobody makes a new version of what a customer put together. They order it again.
              isAsked || order !== null
              ? []
              : ([AskAgainButton(h, { props: { subject: id, label: own.askAgain, look: "main" } })] as const);
      };

      return LoadedPage(h, words, h.queries.quote, (quote) => {
        const { id, isExpired, number, stage, subject } = quote;
        const isOpen = stage === "delivered" && !isExpired;
        const isAccepting = isOpen && mayAccept(quote) && form === "accept";
        const mayChange = isOpen && quote.order === null;
        const isChanging = mayChange && form === "change";
        const back = CustomerRoute.Quote.href({ params: { id } });
        return Page(h, {
          props: { title: subject, isPrivate: true },
          view: (page) =>
            Detail(
              h,
              {
                title: page.title(h.h1),
                state: QuoteState(h, words, texts, quote),
                actions: [
                  ...answers(quote),
                  DownloadButton(h, visit.site, {
                    label: "PDF",
                    path: addresses.documents.quote({ params: { id } }),
                  }),
                  QuoteMenu(h, {
                    props: {
                      subject: id,
                      entries: [
                        mayChange && {
                          label: own.change,
                          icon: "edit",
                          href: CustomerRoute.Quote.href({ params: { id }, search: { form: "change" } }),
                        },
                      ],
                    },
                  }),
                ],
                notices: [
                  Front(h, {
                    key: "accept",
                    props: { title: isAccepting ? own.acceptTitle(number) : null, name: "form" },
                    slots: {
                      form: isAccepting
                        ? AcceptQuote(h, { props: { quote, back }, onEmit: { Accepted: Message.Accepted } })
                        : null,
                    },
                  }),
                  Front(h, {
                    key: "change",
                    props: { title: isChanging ? own.change : null, name: "form" },
                    slots: {
                      form: isChanging
                        ? ChangeQuote(h, {
                            props: { id, version: quote.version, lines: quote.lines, back },
                            onEmit: { Asked: () => Message.Asked() },
                          })
                        : null,
                    },
                  }),
                ],
                figures: QuoteFigures(h, words, texts, quote),
                aside: [
                  QuoteDetails(h, words, texts, quote),
                  Part(
                    h,
                    {
                      title: own.messages,
                      more: quote.isAsked && Status(h, "info", own.asked(visit.site.companyName)),
                    },
                    Array.isReadonlyArrayNonEmpty(quote.messages) &&
                      QuoteMessages(h, words, quote.messages, {
                        href: (fileId) => addressIn(visit.site, addresses.quotes.download({ params: { id, fileId } })),
                        operator: visit.site.companyName,
                      }),
                    QuoteReply(h, { props: { id } }),
                  ),
                ],
              },
              ...quoteContents(h, words, texts, quote),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([GetQuote.layer, OpenQuote.layer, DeclineQuote.layer, AskAgain.layer]));
