/** A quote for somebody without an account, who has the link from its mail: what it offers, and how they answer it. */
import { Array, Redacted, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { DownloadButton, LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Leave } from "#components/Leave";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { QuoteMessages } from "#components/QuoteMessages";
import { Detail, Figures, Part } from "#components/Record";
import { Notice, Status } from "#components/Show";
import { Words } from "#components/Words";
import { mayAccess } from "#domain/Access";
import { accountName } from "#domain/Accounts";
import { InvoiceId, QuoteId } from "#domain/Ids";
import { QuoteKey } from "#domain/QuoteLinks";
import { QuoteMessageInput, type QuoteView } from "#domain/Quotes";

import { addresses, aside, commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { AcceptByLink } from "./AcceptByLink.ts";
import { QuoteDetails, QuoteFigures, quoteContents } from "./QuoteParts.ts";
import { QuoteState } from "./QuoteState.ts";

class GetSharedQuote extends UiHttpApi.QueryService<GetSharedQuote>()("customer/GetSharedQuote", {
  ...queries,
  group: "quoteLinks",
  endpoint: "view",
}) {}
class OpenSharedQuote extends UiHttpApi.CommandService<OpenSharedQuote>()("customer/OpenSharedQuote", {
  ...aside,
  group: "quoteLinks",
  endpoint: "open",
}) {}
class DeclineSharedQuote extends UiHttpApi.CommandService<DeclineSharedQuote>()("customer/DeclineSharedQuote", {
  ...commands,
  group: "quoteLinks",
  endpoint: "decline",
}) {}
class AskAgainByLink extends UiHttpApi.CommandService<AskAgainByLink>()("customer/AskAgainByLink", {
  ...commands,
  group: "quoteLinks",
  endpoint: "askAgain",
}) {}
class WriteByLink extends UiHttpApi.CommandService<WriteByLink>()("customer/WriteByLink", {
  ...commands,
  group: "quoteLinks",
  endpoint: "write",
}) {}
class TakeQuote extends UiHttpApi.CommandService<TakeQuote>()("customer/TakeQuote", {
  ...commands,
  group: "quotes",
  endpoint: "take",
}) {}

const Link = Schema.Struct({ id: QuoteId, token: QuoteKey });
type Link = typeof Link.Type;

const DeclineButton = Action.make("DeclineSharedButton", Link, {
  command: DeclineSharedQuote,
  args: (params) => ({ params }),
});
const AskAgainButton = Action.make("AskAgainByLinkButton", Link, {
  command: AskAgainByLink,
  args: (params) => ({ params }),
});
/** It is in the account from then on, where it is answered. */
const TakeButton = Action.make("TakeQuoteButton", Link, {
  command: TakeQuote,
  args: ({ id, token }) => ({ params: { id }, payload: { token } }),
  backTo: ({ id }) => CustomerRoute.Quote.href({ params: { id }, search: { form: "accept" } }),
});

const ReplyForm = Form.about("SharedQuoteReply", Link, {
  input: QuoteMessageInput,
  command: WriteByLink,
  args: (payload, params) => ({ params, payload }),
  isOnceOnly: true,
});

const Message = UiSchema.TaggedEnum({ Noted: {}, Accepted: { invoice: InvoiceId } });

const { Invoice: invoicePage } = Router.navigable(CustomerRoute);

const linkOf = ({ id, token }: Extract<CustomerRoute, { _tag: "SharedQuote" }>["params"]): Link => ({
  id,
  token: Redacted.make(token),
});

export const SharedQuote = Html.component({
  name: "SharedQuote",
  props: Schema.Struct({ route: CustomerRoute.subset(["SharedQuote"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { shared: { query: GetSharedQuote, args: ({ props }) => ({ params: linkOf(props.route.params) }) } },
})
  .make({
    // A browser that shows it counts, and not whoever only asks for the address.
    init: ($) =>
      $.set(null).run(
        OpenSharedQuote.make({ params: linkOf($.props.route.params) }).pipe(
          Command.match({ onSuccess: () => Message.Noted(), onFailure: () => Message.Noted() }),
          Command.skipOnRestore,
        ),
      ),
    update: {
      Noted: ($) => $.model,
      // They are a customer from now on, which only a page learns that is loaded anew.
      Accepted: ($, { invoice }) => {
        const paying = { params: { id: invoice }, search: { form: "pay" as const } };
        return $.run(
          invoicePage.replace(paying).pipe(Command.asNoop),
          Leave.make({ to: CustomerRoute.Invoice.href(paying) }).pipe(Command.asNoop),
        );
      },
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { session, site } = visit;
      const { quotes: own, share } = texts.billing;
      const { params, search } = h.props.route;
      const link = linkOf(params);
      const here = CustomerRoute.SharedQuote.href({ params });
      const offeredBy = [texts.billing.invoice.issuer, site.companyName] as const;

      /** Whoever is signed in answers it for their account, and everybody else gets one with it. */
      const acceptButton = () =>
        session === null
          ? LinkButton(h, {
              label: own.accept,
              look: "main",
              href: CustomerRoute.SharedQuote.href({ params, search: { form: "accept" } }),
            })
          : mayAccess(session, "quotes") &&
            TakeButton(h, { props: { subject: link, label: own.takeInto(accountName(session)), look: "main" } });

      const answers = ({ isAsked, isExpired, stage }: QuoteView) =>
        stage === "delivered" && !isExpired
          ? ([
              acceptButton(),
              DeclineButton(h, {
                props: {
                  subject: link,
                  label: own.decline,
                  doubt: { question: own.declineQuestion, consequence: own.declineConsequence },
                },
              }),
            ] as const)
          : isAsked
            ? []
            : ([AskAgainButton(h, { props: { subject: link, label: own.askAgain, look: "main" } })] as const);

      return LoadedPage(h, words, h.queries.shared, (shared) =>
        Page(h, {
          props: { title: shared._tag === "Found" ? shared.quote.subject : texts.titles.Quote, isPrivate: true },
          view: (page) => {
            const title = page.title(h.h1);
            if (shared._tag !== "Found") {
              const isTaken = shared._tag === "Taken";
              return h.section.class("stack stack-l").children(
                title,
                Notice(h, "info", isTaken ? own.taken : share.over),
                Figures(h, [offeredBy]),
                isTaken &&
                  LinkButton(h, {
                    label: texts.titles.Quote,
                    look: "main",
                    href: CustomerRoute.Quote.href({ params: { id: params.id } }),
                  }),
              );
            }
            const { quote, reader } = shared;
            const isAccepting =
              session === null && quote.stage === "delivered" && !quote.isExpired && search.form === "accept";
            return Detail(
              h,
              {
                title,
                state: QuoteState(h, words, texts, quote),
                actions: [
                  ...answers(quote),
                  session === null &&
                    LinkButton(h, {
                      label: words.messages.common.signIn,
                      href: CustomerRoute.SignIn.href({ search: { next: here } }),
                    }),
                  DownloadButton(h, site, { label: "PDF", path: addresses.quoteLinks.document({ params: link }) }),
                ],
                notices: [
                  Front(h, {
                    key: "accept",
                    props: { title: isAccepting ? own.acceptTitle(quote.number) : null, name: "form" },
                    slots: {
                      form: isAccepting
                        ? AcceptByLink(h, {
                            props: { quote, reader, token: link.token, back: here },
                            onEmit: { Accepted: Message.Accepted },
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
                      more: quote.isAsked && Status(h, "info", own.asked(site.companyName)),
                    },
                    Array.isReadonlyArrayNonEmpty(quote.messages) &&
                      QuoteMessages(h, words, quote.messages, { operator: site.companyName }),
                    ReplyForm(h, {
                      props: { success: null, subject: link, initial: { message: "" } },
                      view: (form) => {
                        const fields = Fields.of(h, words, form);
                        return fields.form(
                          fields.area(fields.cell("message"), { label: own.reply, rows: 3 }),
                          fields.submit(texts.support.question.send, "side"),
                        );
                      },
                    }),
                  ),
                ],
              },
              ...quoteContents(h, words, texts, quote),
            );
          },
        }),
      );
    },
  })
  .pipe(
    Component.provide([
      GetSharedQuote.layer,
      OpenSharedQuote.layer,
      DeclineSharedQuote.layer,
      AskAgainByLink.layer,
      WriteByLink.layer,
      TakeQuote.layer,
    ]),
  );
