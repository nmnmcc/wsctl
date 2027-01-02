/** What the server finds that something brings with it which staff are about to do, above the button that does it. */
import { Array, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { Html } from "effect/ui/html";

import { type Effect, Effects, mostEffects } from "#components/Effects";
import { explain, type Failure } from "#components/Failure";
import { Notice } from "#components/Show";
import type { Wording } from "#components/Words";
import * as Amount from "#domain/Amount";
import { Consequence, type Consequences as Found } from "#domain/Consequences";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { serviceTitle } from "./Links.ts";

/** What is asked for is not complete before the form is. Until then, and if there is nothing, nothing is said. */
export const Consequences = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  result: AsyncResult.AsyncResult<Found, Failure>,
  /** What the page knows by itself. */
  more: ReadonlyArray<Effect> = [],
  /** What of that counts more than all that the server finds. */
  first: ReadonlyArray<Effect> = [],
) => {
  const { format } = words;
  const { consequences: own } = texts.frame;
  const failure = AsyncResult.error(result);
  // Why it is refused counts more than what it was before.
  if (Option.isSome(failure)) return Notice(h, "bad", explain(failure.value, words));
  const found = Option.getOrElse(AsyncResult.value(result), (): Found => []);
  const effectOf = Consequence.match({
    Relief: ({ by, invoice, isWhole }): Effect => {
      const number = invoice.number ?? texts.billing.invoices.draft;
      return {
        icon: "invoice",
        name: isWhole ? own.withdrawn(number) : own.reduced(number),
        end: format.money({ ...by, amount: Amount.negate(by.amount) }),
      };
    },
    Settled: ({ from, invoice, on, to }): Effect => {
      const number = invoice.number ?? texts.billing.invoices.draft;
      return {
        icon: "invoice",
        ...(on === undefined && to.amount === 0
          ? { name: texts.billing.invoice.title(number), end: words.messages.vocabulary.invoiceStatus.paid }
          : {
              name: on === undefined ? own.settled(number) : own.settledOn(number, format.day(on)),
              before: format.money(from),
              end: format.money(to),
            }),
      };
    },
    Owed: ({ invoice, of }): Effect => ({
      icon: "invoice",
      name: own.owed(invoice.number ?? texts.billing.invoices.draft),
      end: format.money(of),
    }),
    Uncharged: ({ on }): Effect => ({ icon: "schedule", name: own.uncharged, end: format.day(on) }),
    Credit: ({ from, to }): Effect => ({
      icon: "currency",
      name: texts.billing.bank.credit,
      before: format.money(from),
      end: format.money(to),
    }),
    Splittable: ({ until }): Effect => ({ icon: "undo", name: own.splittable, end: format.day(until) }),
    Bill: ({ credit, customer, of }): Effect => ({
      icon: "invoice",
      ...(credit.amount === 0
        ? { name: own.bill(customer.name), end: format.money(of) }
        : {
            name: own.billFromCredit(customer.name, format.money(credit)),
            end: own.billLeft(
              format.money(of),
              format.money({ ...of, amount: Amount.subtract(of.amount, credit.amount) }),
            ),
          }),
    }),
    CreditNote: ({ number, of }): Effect => ({
      icon: "undo",
      name: own.creditNote(number),
      end: format.money({ ...of, amount: Amount.negate(of.amount) }),
    }),
    Invoices: ({ count }): Effect => ({ icon: "invoice", name: own.invoices, end: format.number(count) }),
    Tickets: ({ count }): Effect => ({ icon: "ticket", name: own.tickets, end: format.number(count) }),
    Messages: ({ count }): Effect => ({ icon: "note", name: own.messages, end: format.number(count) }),
    Copies: ({ count }): Effect => ({ icon: "mail", name: own.copies, end: format.number(count) }),
    Files: ({ count }): Effect => ({ icon: "file", name: own.files, end: format.number(count) }),
    Proposals: ({ count }): Effect => ({ icon: "handshake", name: own.proposals, end: format.number(count) }),
    Order: ({ order }): Effect => ({
      icon: "order",
      name: texts.sales.order.title(order.number),
      end: words.messages.vocabulary.orderStatus.cancelled,
    }),
    Customer: ({ email, name }): Effect => ({ icon: "customer", name: own.customer(name), end: email }),
    Renewal: ({ day, of, service }): Effect => ({
      icon: "invoice",
      name: own.renewal(serviceTitle(words, texts, service), format.day(day)),
      end: format.money(of),
    }),
    Billing: ({ day, of }): Effect => ({ icon: "invoice", name: own.billing(format.day(day)), end: format.money(of) }),
    Pursuit: ({ from }): Effect => ({
      icon: "schedule",
      name: own.pursuit,
      end: from === null ? own.unpursued : own.pursuedFrom(format.day(from)),
    }),
    Mails: ({ count, to }): Effect => ({
      icon: "mail",
      name: own.mails,
      end: to === undefined ? format.number(count) : format.list(to),
    }),
    Suspension: ({ from, service, to }): Effect => ({
      icon: "suspend",
      name: own.suspension(serviceTitle(words, texts, service)),
      end: to === null ? own.never : format.day(to),
      ...(from === null ? {} : { before: format.day(from) }),
    }),
  });
  // Of what is found some is only counted if there is much of it. What the page knows is always there.
  const [shown, others] = Array.splitAt(
    Array.map(found, effectOf),
    Math.max(mostEffects - first.length - more.length, 0),
  );
  const all = [...first, ...shown, ...more, ...others];
  return Array.isReadonlyArrayEmpty(all) ? null : Effects(h, words, all);
};
