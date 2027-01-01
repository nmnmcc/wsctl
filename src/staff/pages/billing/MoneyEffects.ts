/** What comes of money that staff note, or put right, above the button that does it. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import type { Effect } from "#components/Effects";
import type { Failure } from "#components/Failure";
import { Words } from "#components/Words";
import { Collection } from "#domain/Collecting";
import { Consequence, type Consequences as Found } from "#domain/Consequences";
import { DisputeId, InvoiceId, TransactionId } from "#domain/Ids";
import { Withdrawal } from "#domain/Invoices";
import { Money } from "#domain/Money";
import { ReceivedPayment, Refund, TransactionCorrection } from "#domain/Payments";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";
import { Consequences } from "../../Consequences.ts";
import { Texts } from "../../Texts.ts";

class ForeseeCollection extends UiHttpApi.QueryService<ForeseeCollection>()("staff/ForeseeCollection", {
  ...queries,
  group: "staffBilling",
  endpoint: "foreseeCollection",
}) {}
class ForeseePayment extends UiHttpApi.QueryService<ForeseePayment>()("staff/ForeseePayment", {
  ...queries,
  group: "staffBilling",
  endpoint: "foreseePayment",
}) {}
class ForeseeCorrection extends UiHttpApi.QueryService<ForeseeCorrection>()("staff/ForeseeCorrection", {
  ...queries,
  group: "staffBilling",
  endpoint: "foreseeCorrection",
}) {}

class ForeseeCancellation extends UiHttpApi.QueryService<ForeseeCancellation>()("staff/ForeseeCancellation", {
  ...queries,
  group: "staffBilling",
  endpoint: "foreseeCancellation",
}) {}

class ForeseeAcceptance extends UiHttpApi.QueryService<ForeseeAcceptance>()("staff/ForeseeAcceptance", {
  ...queries,
  group: "staffBilling",
  endpoint: "foreseeAcceptance",
}) {}

class ForeseeRefund extends UiHttpApi.QueryService<ForeseeRefund>()("staff/ForeseeRefund", {
  ...queries,
  group: "staffBilling",
  endpoint: "foreseeRefund",
}) {}

/** What is asked is the same whatever the note says, and the mail is told by the form, which knows to whom it goes. */
const quiet = { note: "", notify: false };

const isOfInvoices = Consequence.isAnyOf(["Settled", "Owed"]);

/** What becomes of the invoices comes first, as that is what the money is for. */
const inOrder = (result: AsyncResult.AsyncResult<Found, Failure>) =>
  AsyncResult.map(result, (found): Found => [
    ...Array.filter(found, isOfInvoices),
    ...Array.filter(found, (each) => !isOfInvoices(each)),
  ]);

const mailTo = (texts: StaffTexts, message: "PaymentRecorded" | "PayoutRecorded", email: string): Effect => ({
  icon: "mail",
  name: texts.templates.title[message],
  end: email,
});

/** What a form holds that is not filled in yet has no effects, and nothing is asked of it. */
const read = <A, I>(schema: Schema.Codec<A, I>) => {
  const decode = Schema.decodeUnknownOption(schema);
  return (value: unknown) => Option.getOrNull(decode(value));
};
export const readCollection = read(Collection);
export const readPayment = read(ReceivedPayment);
export const readCorrection = read(TransactionCorrection);
export const readRefund = read(Refund);

export const CollectionEffects = Html.component({
  name: "CollectionEffects",
  props: Schema.Struct({ id: InvoiceId, collection: Schema.NullOr(Collection) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    found: {
      query: ForeseeCollection,
      args: ({ props: { collection, id } }) =>
        // Nothing comes of a link before somebody pays with it.
        collection === null || collection._tag === "Link" ? undefined : { params: { id }, payload: collection },
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => h.div.children(Consequences(h, h.reads.words, h.reads.texts, inOrder(h.queries.found))),
  })
  .pipe(Component.provide(ForeseeCollection.layer));

/** What goes together with an invoice that is cancelled, and what becomes of the money that was paid for it. */
export const CancelEffects = Html.component({
  name: "CancelEffects",
  props: Schema.Struct({ id: InvoiceId, time: Withdrawal.fields.time }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    found: {
      query: ForeseeCancellation,
      args: ({ props: { id, time } }) => ({ params: { id }, payload: { time, reason: "", notify: false } }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => h.div.children(Consequences(h, h.reads.words, h.reads.texts, h.queries.found)),
  })
  .pipe(Component.provide(ForeseeCancellation.layer));

/** What comes of money that goes back, with what the provider keeps of the payment, and that nothing ends by it. */
export const RefundEffects = Html.component({
  name: "RefundEffects",
  props: Schema.Struct({
    id: TransactionId,
    refund: Schema.NullOr(Refund),
    /** Nothing if the provider got none, or is not the one who pays back. */
    fee: Schema.NullOr(Money),
    /** Whether it was paid for something that goes on. */
    isPaid: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    found: {
      query: ForeseeRefund,
      args: ({ props: { id, refund } }) =>
        refund === null ? undefined : { params: { id }, payload: { ...refund, reason: "", notify: false } },
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { fee, isPaid, refund } = h.props;
      const { refunding } = texts.billing;
      if (refund === null) return h.div;
      return h.div.children(
        Consequences(h, words, texts, inOrder(h.queries.found), [
          ...(fee === null
            ? []
            : [{ icon: "payment", name: refunding.feeKept, end: words.format.money(fee) } as const]),
          // Whoever wants to end what was paid for does that on its page.
          ...(isPaid ? [{ icon: "server", name: texts.titles.Services, end: refunding.goingOn } as const] : []),
        ]),
      );
    },
  })
  .pipe(Component.provide(ForeseeRefund.layer));

/** What comes of a dispute that is given up. */
export const AcceptanceEffects = Html.component({
  name: "AcceptanceEffects",
  props: Schema.Struct({ id: DisputeId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { found: { query: ForeseeAcceptance, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { disputes: own } = texts.billing;
      const result = inOrder(h.queries.found);
      const isWithout = Option.exists(AsyncResult.value(result), Array.isReadonlyArrayEmpty);
      return h.div.children(
        Consequences(h, words, texts, result, [
          ...(isWithout ? [{ icon: "payment", name: own.stays } as const] : []),
          { icon: "warning", name: texts.support.final },
        ]),
      );
    },
  })
  .pipe(Component.provide(ForeseeAcceptance.layer));

export const PaymentEffects = Html.component({
  name: "PaymentEffects",
  props: Schema.Struct({ id: InvoiceId, payment: Schema.NullOr(ReceivedPayment), email: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    found: {
      query: ForeseePayment,
      args: ({ props: { id, payment } }) =>
        payment === null
          ? undefined
          : {
              params: { id },
              // The form itself says that the number is missing.
              payload: { ...payment, ...quiet, reference: payment.reference || "–" },
            },
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { email, payment } = h.props;
      const isTold = payment?.notify === true;
      return h.div.children(
        Consequences(
          h,
          words,
          texts,
          inOrder(h.queries.found),
          isTold ? [mailTo(texts, "PaymentRecorded", email)] : [],
        ),
      );
    },
  })
  .pipe(Component.provide(ForeseePayment.layer));

export const CorrectionEffects = Html.component({
  name: "CorrectionEffects",
  props: Schema.Struct({
    id: TransactionId,
    isPayout: Schema.Boolean,
    correction: Schema.NullOr(TransactionCorrection),
    email: Schema.String,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    found: {
      query: ForeseeCorrection,
      args: ({ props: { correction, id } }) =>
        correction === null ? undefined : { params: { id }, payload: { ...correction, ...quiet } },
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { correction, email, isPayout } = h.props;
      const isTold = correction?.notify === true;
      return h.div.children(
        Consequences(
          h,
          words,
          texts,
          inOrder(h.queries.found),
          isTold ? [mailTo(texts, isPayout ? "PayoutRecorded" : "PaymentRecorded", email)] : [],
        ),
      );
    },
  })
  .pipe(Component.provide(ForeseeCorrection.layer));
