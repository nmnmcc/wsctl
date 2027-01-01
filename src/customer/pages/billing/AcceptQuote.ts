/** The form in front of a quote that accepts it, with the invoices that come of that. */
import { Array, Effect, Option, Schema, Struct } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Effects } from "#components/Effects";
import { changing } from "#components/Everything";
import { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Day, Status } from "#components/Show";
import { Finish, Wrong } from "#components/Submission";
import { Table } from "#components/Table";
import { wholly } from "#components/Unattended";
import { Words } from "#components/Words";
import { mayAccess } from "#domain/Access";
import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import { InvoiceId, PayMethodId, QuoteId } from "#domain/Ids";
import { OwnQuoteAcceptance, QuoteView } from "#domain/Quotes";
import { Rate, whole } from "#domain/Rate";
import type { HostName } from "#domain/Text";

import { Agreed, Agreement } from "../../Agreement.ts";
import { CustomerClient } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { canOrder, StateOf } from "../store/Domains.ts";
import { FollowNames, lookOf } from "../store/Queries.ts";
import { WithdrawalPart } from "../withdrawals/Told.ts";
import { methodName } from "./Charged.ts";
import { Payment, payNow } from "./PayNow.ts";
import { ListPayMethods, methodOf, otherWay, usableIn, WayField } from "./Way.ts";

const Accepted = Schema.Struct({ invoice: InvoiceId, payment: Payment });

/** Accepts it, and pays what is due now with a payment method that is kept, if one was chosen. */
class Accept extends Command.Service<Accept>()("customer/AcceptQuote", {
  args: { id: QuoteId, acceptance: Schema.toType(OwnQuoteAcceptance), method: Schema.NullOr(PayMethodId) },
  success: Schema.toType(Accepted),
  error: Failure,
  ...changing,
}) {
  static readonly layer = this.toLayer(
    Effect.flatMap(CustomerClient, (client) =>
      wholly(({ acceptance, id, method }) =>
        Effect.gen(function* () {
          const invoice = yield* client.quotes.accept({ params: { id }, payload: acceptance });
          return { invoice: invoice.id, payment: yield* payNow(client, invoice, method) };
        }).pipe(HttpApiClientError.wrap),
      ),
    ),
  );
}

const { id, total: sum, version } = QuoteView.fields;

/** The names that it registers, which somebody else can take as long as nobody has accepted it. */
const registeredWith = ({ order }: QuoteView): ReadonlyArray<HostName> =>
  Array.map(
    Array.filter(order?.domains ?? [], ({ kind }) => kind === "register"),
    ({ name }) => name,
  );

const Body = Form.about("AcceptQuoteForm", Schema.Struct({ id, version, total: sum }), {
  input: Schema.Struct({
    purchaseOrder: OwnQuoteAcceptance.fields.purchaseOrder,
    isAgreed: Agreed,
    /** Whether it is to begin before the time is over in which a private customer can withdraw. */
    beginsAtOnce: Schema.Boolean,
    /** With what it is paid at once. Nothing if they choose that with the invoice. */
    method: Schema.NullOr(PayMethodId),
  }),
  command: Accept,
  args: ({ beginsAtOnce, method, purchaseOrder }, { id: quoteId, ...read }) => ({
    id: quoteId,
    acceptance: { ...read, purchaseOrder, beginsAtOnce },
    method,
  }),
  isOnceOnly: true,
});

const Message = UiSchema.TaggedEnum({ Sent: { result: Schema.toType(Accepted) } });
const Events = UiSchema.TaggedEnum({ Accepted: Accepted.fields });

export const AcceptQuote = Html.component({
  name: "AcceptQuote",
  props: Schema.Struct({
    quote: QuoteView,
    /** The page that this is in front of. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    /** Somebody may have registered a domain since the quote was made. */
    found: {
      query: FollowNames,
      args: ({ props: { quote }, reads: { visit } }) => {
        const names = registeredWith(quote);
        return Array.isReadonlyArrayEmpty(names) ? undefined : { ...lookOf(visit.reading), names };
      },
    },
    methods: {
      query: ListPayMethods,
      args: ({ reads: { visit } }) => (visit.session !== null && mayAccess(visit.session, "billing") ? {} : undefined),
    },
  },
})
  .make({
    init: () => null,
    update: { Sent: ($, { result }) => $.emit(Events.Accepted(result)) },
    view: (h) => {
      const {
        texts,
        visit: { frame, session },
        words,
      } = h.reads;
      const { format, messages } = words;
      const { document } = messages;
      const { invoice, owing, quotes: own } = texts.billing;
      const { domain } = texts.store;
      const { back, quote } = h.props;
      const { currency, deposit, dueOn, total } = quote;
      const invoices =
        deposit === null
          ? [{ name: texts.titles.Invoice, share: Rate.make(whole), day: dueOn, amount: total }]
          : [
              { name: own.deposit, share: deposit.share, day: dueOn, amount: deposit.now },
              {
                name: own.rest,
                share: Rate.make(whole - deposit.share),
                day: CalendarDate.addDays(dueOn, deposit.restAfter),
                amount: deposit.rest,
              },
            ];
      const now = deposit === null ? total : deposit.now;
      const usable = now > 0 ? usableIn(h.queries.methods) : [];
      const found = Option.getOrNull(AsyncResult.value(h.queries.found));
      const isAwaited = (name: HostName) => found !== null && Array.contains(found.awaited, name);
      const isGone = found !== null && Array.some(found.domains, (one) => !isAwaited(one.name) && !canOrder(one));
      return Body(h, {
        props: {
          success: null,
          subject: Struct.pick(quote, ["id", "version", "total"]),
          initial: {
            purchaseOrder: "",
            isAgreed: frame.termsUrl === null,
            beginsAtOnce: false,
            method: methodOf(usable, null, null)?.id ?? null,
          },
        },
        onEmit: { Sent: Message.Sent },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          const method = fields.cell("method");
          const charged = methodOf(usable, method.value ?? otherWay, null);
          return fields.form(
            Table(h, words, {
              rows: invoices,
              key: ({ name }) => name,
              empty: { add: null },
              columns: [
                { name: texts.titles.Invoice, cell: ({ name }) => name },
                { name: own.share, cell: ({ share }) => format.rate(share) },
                { name: document.dueOn, cell: ({ day }) => Day(h, words, day) },
                { name: document.amount, isNumber: true, cell: ({ amount }) => format.money({ amount, currency }) },
              ],
              sums: [{ label: document.total, value: format.money({ amount: total, currency }), isTotal: true }],
            }),
            found !== null &&
              Table(h, words, {
                rows: found.domains,
                key: ({ name }) => name,
                empty: { add: null },
                columns: [
                  { name: domain.name, cell: ({ name }) => format.host(name) },
                  {
                    name: domain.state,
                    cell: ({ name, state }) =>
                      isAwaited(name) ? Status(h, "quiet", domain.asking) : StateOf(h, texts.store, state),
                  },
                ],
              }),
            Array.isReadonlyArrayNonEmpty(usable) &&
              fields.drawn(method, (within, tell) =>
                WayField(within, words, texts, {
                  usable,
                  method: charged,
                  onPick: (picked) => tell(method.set(picked === otherWay ? null : picked)),
                }),
              ),
            fields.text(fields.cell("purchaseOrder"), { label: document.purchaseOrder }),
            WithdrawalPart(h, words, texts, quote.withdrawal, (box) =>
              fields.checkbox(fields.cell("beginsAtOnce"), box),
            ),
            Agreement(texts, fields, fields.cell("isAgreed"), Struct.pick(frame, ["termsUrl"])),
            Effects(h, words, [
              ...(charged === null
                ? []
                : [
                    {
                      icon: "payment" as const,
                      name: methodName(charged),
                      end: format.money({ amount: Amount.negate(now), currency }),
                    },
                  ]),
              ...Array.map(invoices, ({ amount, name }) => ({
                icon: "invoice" as const,
                name,
                end: format.money({ amount, currency }),
              })),
              ...(session === null ? [] : [{ icon: "mail" as const, name: invoice.receipt, end: session.email }]),
            ]),
            isGone
              ? h.div
                  .class("stack")
                  .children(Wrong(h, messages.rule.domain_not_available), Finish(h, words, back, null))
              : fields.finish(owing.whole(format.money({ amount: total, currency })), back),
          );
        },
      });
    },
  })
  .pipe(Component.provide([Accept.layer, FollowNames.layer, ListPayMethods.layer]));
