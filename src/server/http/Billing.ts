import { Effect, Struct } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { CurrentCustomer, CurrentStaff } from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import { type OwnCreditPurchase, PurchasedCredit } from "#domain/Credit";
import type { InvoiceId, PayableId } from "#domain/Ids";
import type { Withdrawal } from "#domain/Invoices";
import type { Email } from "#domain/Text";

import * as Balances from "../Balances.ts";
import * as BankTransfers from "../BankTransfers.ts";
import * as BillableList from "../BillableList.ts";
import * as Billables from "../Billables.ts";
import * as Billing from "../Billing.ts";
import * as Bookkeeping from "../Bookkeeping.ts";
import * as Charging from "../Charging.ts";
import * as Clearing from "../Clearing.ts";
import * as Collections from "../Collections.ts";
import * as Composing from "../Composing.ts";
import * as CorrectionList from "../CorrectionList.ts";
import * as CorrectionPreviews from "../CorrectionPreviews.ts";
import * as CreditRefunds from "../CreditRefunds.ts";
import * as Credits from "../Credits.ts";
import { apart } from "../database/Changes.ts";
import * as Debtors from "../Debtors.ts";
import * as Disputes from "../Disputes.ts";
import * as Exports from "../Exports.ts";
import * as Holding from "../Holding.ts";
import * as Holds from "../Holds.ts";
import * as InvoiceCourse from "../InvoiceCourse.ts";
import * as InvoiceList from "../InvoiceList.ts";
import * as Invoices from "../Invoices.ts";
import * as MethodLinks from "../MethodLinks.ts";
import * as Objections from "../Objections.ts";
import { inquiry, ofAccount, operation } from "../Operation.ts";
import * as OwnCharges from "../OwnCharges.ts";
import * as OwnCorrections from "../OwnCorrections.ts";
import * as OwnCredit from "../OwnCredit.ts";
import * as OwnInvoices from "../OwnInvoices.ts";
import * as OwnPayments from "../OwnPayments.ts";
import * as Payables from "../Payables.ts";
import * as PaymentLinks from "../PaymentLinks.ts";
import * as PaymentLookup from "../PaymentLookup.ts";
import * as Payments from "../Payments.ts";
import * as PayoutRequests from "../PayoutRequests.ts";
import * as Peppol from "../Peppol.ts";
import * as Provisioning from "../Provisioning.ts";
import * as Renewals from "../Renewals.ts";
import * as Rewriting from "../Rewriting.ts";
import * as Several from "../Several.ts";
import * as Simulation from "../Simulation.ts";
import * as Templates from "../Templates.ts";
import * as Transactions from "../Transactions.ts";
import * as Ways from "../Ways.ts";
import * as Withdrawals from "../Withdrawals.ts";
import { admitted, permitted } from "./Access.ts";
import { changeOwn, readOwn, withOwn } from "./Account.ts";
import { change, read } from "./Customers.ts";
import { explained, summarized } from "./Elsewhere.ts";
import { download, keeping } from "./Files.ts";
import { holdNote, visitor } from "./Gateways.ts";
import { send } from "./Sheets.ts";

/** What someone wants to pay who is signed in. */
const own = (id: PayableId) => Effect.map(CurrentCustomer, ({ session }) => ({ customerId: session.id, id }));

/** Where they want the receipt, if they have said that. */
const receiptOf = (id: PayableId, email: Email | undefined) =>
  email === undefined
    ? Effect.succeed(null)
    : Effect.flatMap(CurrentCustomer, ({ session: { language } }) =>
        readOwn(OwnInvoices.receiptFor(id, { email, language })),
      );

const { payment } = PurchasedCredit.fields;
const outcome = (isBooked: boolean) => ({ isBooked });

/** Whoever may cancel invoices does not thereby get to cancel orders. */
const mayCancel = ({ time }: Pick<Withdrawal, "time">) =>
  permitted("billing.change", ...(time === "dropped" ? (["orders.change"] as const) : []));

/** Pays for credit that was bought. The invoice is there already, so what goes wrong now is told and nothing is undone. */
const paidFor = Effect.fnUntraced(
  function* (id: InvoiceId, way: OwnCreditPurchase["way"]) {
    if (way === undefined) return payment.cases.Open.make({});
    const subject = yield* own(id);
    if ("gateway" in way) {
      return payment.cases.Begun.make({ checkout: yield* Payments.checkout(subject, way.gateway, yield* visitor) });
    }
    return (yield* Payments.pay(subject, way.payMethodId))
      ? payment.cases.Booked.make({})
      : payment.cases.Pending.make({});
  },
  summarized,
  Effect.orElseSucceed(() => payment.cases.Failed.make({})),
);

export const BillingLive = HttpApiBuilder.group(Api, "billing", (handlers) =>
  handlers.handleAll({
    invoices: ({ query }) => readOwn(OwnInvoices.list(query)),
    invoiceSummary: () => readOwn(OwnInvoices.summary),
    invoicesFile: ({ query }) =>
      Effect.flatMap(CurrentCustomer, ({ session }) => Effect.map(readOwn(OwnInvoices.file(session, query)), send)),
    scheduled: () => Effect.flatMap(CurrentCustomer, ({ session }) => readOwn(OwnInvoices.scheduled(session))),
    owed: () => readOwn(OwnInvoices.owed),
    invoice: ({ params }) => readOwn(OwnInvoices.view(params.id)),
    openInvoice: ({ params }) => changeOwn(OwnInvoices.opened(params.id)),
    calculationFile: ({ params }) =>
      Effect.flatMap(CurrentCustomer, ({ session }) =>
        Effect.map(readOwn(OwnInvoices.calculation(session, params.id)), send),
      ),
    corrections: ({ query }) => readOwn(OwnCorrections.list(query)),
    correctionSummary: () => readOwn(OwnCorrections.summary),
    correctionsFile: ({ query }) =>
      Effect.flatMap(CurrentCustomer, ({ session }) => Effect.map(readOwn(OwnCorrections.file(session, query)), send)),
    correction: ({ params }) => readOwn(OwnCorrections.view(params.id)),
    refundCorrection: ({ params }) => changeOwn(CreditRefunds.order(params.id)),
    payment: ({ params }) =>
      Effect.flatMap(CurrentCustomer, ({ session }) => readOwn(OwnPayments.view(session, params.id))),
    gatherInvoices: ({ payload }) => changeOwn(Payables.gatherOwn(payload)),
    jointPayment: ({ params }) => readOwn(OwnInvoices.jointView(params.id)),
    checkOut: ({ params, payload }) =>
      Effect.gen(function* () {
        const subject = {
          ...(yield* own(params.id)),
          ...Struct.pick(payload, ["inFields", "keeps", "order", "returnTo"]),
          receipt: yield* receiptOf(params.id, payload.receiptTo),
        };
        if (payload.credit !== undefined) yield* changeOwn(Billing.useCredit(params.id, payload.credit));
        return yield* summarized(Payments.checkout(subject, payload.gateway, yield* visitor));
      }),
    transfer: ({ params }) => summarized(readOwn(BankTransfers.view(params.id, params.gateway))),
    announceTransfer: ({ params }) => summarized(changeOwn(BankTransfers.announce(params.id, params.gateway))),
    moveCharge: ({ params, payload }) => changeOwn(OwnInvoices.moveCharge(params.id, payload.on)),
    object: ({ params, payload }) =>
      Effect.gen(function* () {
        // What comes of it is a ticket.
        yield* admitted((yield* CurrentCustomer).session, "support");
        return yield* keeping(
          payload,
          (input, files) => withOwn(Objections.raise(params.id, input, files)),
          "attachments",
        );
      }),
    sharePayment: ({ payload }) => changeOwn(PaymentLinks.share(payload)),
    withdrawPaymentLink: ({ params }) => changeOwn(PaymentLinks.withdraw(params.id)),
    withdrawTransfer: ({ params }) => changeOwn(BankTransfers.withdraw(params.id)),
    scanned: ({ params }) =>
      Effect.flatMap(own(params.id), (subject) => summarized(apart(Payments.scanned(subject, params.gateway)))),
    pay: ({ params, payload }) =>
      Effect.gen(function* () {
        const receipt = yield* receiptOf(params.id, payload.receiptTo);
        const subject = { ...(yield* own(params.id)), receipt };
        if (payload.credit !== undefined) yield* changeOwn(Billing.useCredit(params.id, payload.credit));
        return outcome(yield* summarized(Payments.pay(subject, payload.payMethodId)));
      }),
    payFromCredit: ({ params, payload }) =>
      Effect.flatMap(receiptOf(params.id, payload.receiptTo), (receipt) =>
        changeOwn(Billing.payFromCredit(params.id, receipt)),
      ),
    credit: ({ query }) => readOwn(OwnCredit.list(query)),
    creditSummary: () => readOwn(OwnCredit.summary),
    creditFile: ({ query }) =>
      Effect.flatMap(CurrentCustomer, ({ session }) => Effect.map(readOwn(OwnCredit.file(session, query)), send)),
    buyCredit: ({ payload }) =>
      Effect.gen(function* () {
        const invoiceId = yield* changeOwn(OwnCredit.buy(payload));
        return { invoiceId, payment: yield* paidFor(invoiceId, payload.way) };
      }),
    requestPayout: ({ payload }) => changeOwn(PayoutRequests.request("credit", payload)),
    withdrawPayout: ({ params }) => changeOwn(PayoutRequests.withdraw("credit", params.id)),
    payMethods: () => readOwn(Payments.methods),
    arrangePayMethods: ({ payload }) => changeOwn(Payments.arrange(payload)),
    charging: () => readOwn(Charging.view),
    chooseCharging: ({ payload }) => changeOwn(Charging.choose(payload)),
    charges: ({ query }) => readOwn(OwnCharges.list(query)),
    editPayMethod: ({ params, payload }) =>
      Effect.flatMap(CurrentCustomer, ({ session }) => summarized(Payments.edit(session.id, params.id, payload))),
    removePayMethod: ({ params }) =>
      Effect.flatMap(CurrentCustomer, ({ session }) => Payments.forgetOwn(session.id, params.id)),
    payMethodKeepers: () => readOwn(Payments.keepersFor("customer")),
    keepPayMethod: ({ payload: { gateway, ...wanted } }) =>
      Effect.flatMap(CurrentCustomer, ({ session }) =>
        summarized(Payments.beginKeeping(session.id, gateway, { side: "customer", ...wanted })),
      ).pipe(Effect.flatMap(({ begun, note }) => Effect.as(holdNote(note), begun))),
  }),
);

export const StaffBillingLive = HttpApiBuilder.group(Api, "staffBilling", (handlers) =>
  handlers.handleAll({
    invoices: ({ query }) => inquiry(InvoiceList.list(query)),
    invoiceSums: ({ query }) => inquiry(InvoiceList.sums(query)),
    invoiceFile: ({ query }) =>
      Effect.flatMap(CurrentStaff, ({ session }) => Effect.map(inquiry(Exports.ofInvoices(query, session)), send)),
    addInvoice: (request) => change(Composing.compose(request.payload))(request),
    previewInvoice: ({ params, payload }) => Composing.preview(params.id, payload),
    invoice: ({ params }) => inquiry(Billing.staffView(params.id)),
    simulateInvoice: ({ params }) => inquiry(Simulation.simulateInvoice(params.id)),
    movedSuspensions: ({ query }) => inquiry(Simulation.movedSuspensions(query)),
    invoiceCourse: ({ params }) => inquiry(InvoiceCourse.of(params.id)),
    invoiceLog: ({ params, query }) => inquiry(Billing.log(params.id, query)),
    deliveries: ({ params }) => inquiry(Peppol.deliveriesOf(params.id)),
    submitEarlier: ({ params, payload }) => operation(Bookkeeping.submitEarlier(params.bookkeeper, payload)),
    editInvoice: ({ params, payload }) => operation(Composing.rewrite(params.id, payload)),
    issueInvoice: ({ params, payload }) => operation(Composing.issue(params.id, payload)),
    copyInvoice: ({ params }) => operation(Billing.withOwnerOf(params.id)(Rewriting.copy(params.id))),
    replaceInvoice: ({ params, payload }) =>
      operation(Billing.withOwnerOf(params.id)(Rewriting.replace(params.id, payload))),
    splitInvoice: ({ params, payload }) =>
      operation(Billing.withOwnerOf(params.id)(Rewriting.split(params.id, payload))),
    mergeInvoices: (request) => change(Rewriting.merge(request.payload))(request),
    gatherInvoices: (request) => change(PaymentLinks.request(request.payload))(request),
    billables: ({ query }) => inquiry(BillableList.list(query)),
    billableSums: ({ query }) => inquiry(BillableList.sums(query)),
    billableFile: ({ query }) =>
      Effect.flatMap(CurrentStaff, ({ session }) => Effect.map(inquiry(Exports.ofBillables(query, session)), send)),
    payer: ({ params }) => inquiry(ofAccount(params.id)(BillableList.payer)),
    addBillable: (request) => change(Billables.add(request.payload))(request),
    addWork: (request) => change(Billables.addWork(request.payload))(request),
    billable: ({ params }) => inquiry(BillableList.view(params.id)),
    editBillable: ({ params, payload }) =>
      operation(Billables.withOwnerOf(params.id)(Billables.edit(params.id, payload))),
    removeBillable: ({ params }) => operation(Billables.withOwnerOf(params.id)(Billables.remove(params.id))),
    invoiceBillables: ({ payload }) => Renewals.invoiceBillables(payload.billables),
    stopBillable: ({ params }) => operation(Billables.withOwnerOf(params.id)(Billables.stop(params.id))),
    removeBillables: ({ payload }) =>
      Several.each(payload.billables, (id) => operation(Billables.withOwnerOf(id)(Billables.remove(id)))),
    planBillables: ({ payload: { billables, plan } }) =>
      Several.each(billables, (id) => operation(Billables.withOwnerOf(id)(Billables.plan(id, plan)))),
    productOffers: ({ query }) => inquiry(Billables.offers(query.currency)),
    renewals: read(Renewals.upcoming),
    invoiceDue: (request) => change(Renewals.invoiceDue(request.payload))(request),
    removeDraft: ({ params }) => operation(Billing.withOwnerOf(params.id)(Billing.removeDraft(params.id))),
    cancelInvoice: ({ params, payload }) =>
      Effect.andThen(
        mayCancel(payload),
        operation(Billing.withOwnerOf(params.id)(Withdrawals.cancelInvoice(params.id, payload))),
      ),
    foreseeCancellation: ({ params, payload }) =>
      Effect.andThen(mayCancel(payload), Withdrawals.foreseeCancelling(params.id, payload)),
    addCreditNote: ({ params, payload }) =>
      operation(Billing.withOwnerOf(params.id)(Billing.credit(params.id, payload))),
    addDebitNote: ({ params, payload }) => operation(Billing.withOwnerOf(params.id)(Billing.debit(params.id, payload))),
    sumLines: ({ payload }) => inquiry(Billing.sumLines(payload)),
    previewCorrection: ({ params, payload }) =>
      Effect.andThen(
        payload._tag === "Cancel" ? mayCancel(payload) : Effect.void,
        CorrectionPreviews.of(params.id, payload),
      ),
    corrections: ({ query }) => inquiry(CorrectionList.list(query)),
    correctionSummary: ({ query }) => inquiry(CorrectionList.summary(query)),
    correctionFile: ({ query }) =>
      Effect.flatMap(CurrentStaff, ({ session }) => Effect.map(inquiry(Exports.ofCorrections(query, session)), send)),
    chooseWay: ({ params, payload }) =>
      operation(Billing.withOwnerOf(params.id)(Invoices.chooseWay(params.id, payload.gateway))),
    releaseInvoice: ({ params }) => operation(Billing.withOwnerOf(params.id)(Holds.release(params.id))),
    clearAgain: ({ params }) => operation(Clearing.again(params.id)),
    clearedElsewhere: ({ params, payload }) => operation(Clearing.elsewhere(params.id, payload)),
    resendInvoice: ({ params }) => operation(Billing.withOwnerOf(params.id)(Billing.resend(params.id))),
    debtors: ({ query }) => inquiry(Debtors.list(query)),
    remind: ({ payload: { invoices, ...reminder } }) => Debtors.send(invoices, reminder),
    reminderTemplates: () => inquiry(Templates.wordingFor("Invoice", "PaymentReminder")),
    foreseeReminders: ({ payload: { invoices, ...reminder } }) => Debtors.foresee(invoices, reminder),
    resendSeveral: ({ payload }) => Billing.onEach(payload.invoices, Billing.resend),
    hold: ({ payload: { invoices, ...holding } }) => Holding.hold(invoices, holding),
    foreseeHold: ({ payload: { invoices, ...holding } }) => Holding.foresee(invoices, holding),
    chargeSeveral: ({ payload }) => Billing.onEach(payload.invoices, Debtors.charge),
    suspendSeveral: ({ payload }) => Billing.onEach(payload.invoices, Provisioning.suspendFor),
    cancelSeveral: ({ payload: { invoices, ...withdrawal } }) =>
      Effect.andThen(
        mayCancel(withdrawal),
        Billing.onEach(invoices, (id) => Withdrawals.cancelInvoice(id, withdrawal)),
      ),
    addPayment: ({ params, payload }) =>
      operation(Billing.withOwnerOf(params.id)(Transactions.pay(params.id, payload))),
    foreseePayment: ({ params, payload }) => Transactions.foreseePayment(params.id, payload),
    collect: ({ params, payload }) => explained(Collections.collect(params.id, payload)),
    foreseeCollection: ({ params, payload }) => Collections.foresee(params.id, payload),
    transactions: ({ query }) => inquiry(Transactions.list(query)),
    transactionCounts: ({ query }) => inquiry(Transactions.counts(query)),
    transactionSums: ({ query }) => inquiry(Transactions.sums(query)),
    transactionFile: ({ query }) =>
      Effect.flatMap(CurrentStaff, ({ session }) => Effect.map(inquiry(Exports.ofTransactions(query, session)), send)),
    transaction: ({ params }) => inquiry(Transactions.view(params.id)),
    editTransaction: ({ params, payload }) =>
      operation(Transactions.withOwnerOf(params.id)(Transactions.edit(params.id, payload))),
    correctTransaction: ({ params, payload }) => explained(Transactions.correct(params.id, payload)),
    foreseeCorrection: ({ params, payload }) => Transactions.foreseeCorrection(params.id, payload),
    receiveMoney: (request) => change(Transactions.receive(request.payload))(request),
    payMoneyOut: (request) => change(Transactions.payOut(request.payload))(request),
    refund: ({ params, payload }) => explained(Payments.refund(params.id, payload)),
    foreseeRefund: ({ params, payload }) => CorrectionPreviews.ofRefund(params.id, payload),
    strikePayment: ({ params }) => explained(Payments.strike(params.id)),
    disputes: ({ query }) => inquiry(Disputes.list(query)),
    disputeCounts: ({ query }) => inquiry(Disputes.counts(query)),
    disputeFile: ({ query }) =>
      Effect.flatMap(CurrentStaff, ({ session }) => Effect.map(inquiry(Exports.ofDisputes(query, session)), send)),
    dispute: ({ params }) => inquiry(Disputes.view(params.id)),
    keepEvidenceFile: ({ params, payload }) =>
      explained(
        Disputes.alone(
          keeping(
            { input: null, ...payload },
            (_, files) => Disputes.keepFile(params.id, params.kind, files),
            "accounts",
          ),
          params.id,
        ),
      ),
    evidenceFile: ({ params }) => Effect.map(inquiry(Disputes.file(params.id, params.kind)), download),
    removeEvidenceFile: ({ params }) =>
      explained(Disputes.alone(operation(Disputes.removeFile(params.id, params.kind)), params.id)),
    foreseeAcceptance: ({ params }) => CorrectionPreviews.ofAcceptance(params.id),
    answerDispute: ({ params, payload }) => explained(Disputes.answer(params.id, payload.evidence, payload.submit)),
    acceptDispute: ({ params }) => explained(Disputes.accept(params.id)),
    payoutRequests: ({ query }) => inquiry(PayoutRequests.list(query)),
    payoutRequest: ({ params }) => inquiry(PayoutRequests.view(params.id)),
    payRequest: ({ params, payload }) =>
      operation(PayoutRequests.withOwnerOf(params.id)(PayoutRequests.pay(params.id, payload))),
    declineRequest: ({ params, payload }) =>
      operation(PayoutRequests.withOwnerOf(params.id)(PayoutRequests.decline(params.id, payload))),
    lookupProviders: () => PaymentLookup.providers,
    lookUpPayment: ({ params, query }) => explained(PaymentLookup.find(params.gateway, query.reference)),
    bookPayment: ({ params, payload }) => explained(PaymentLookup.book(params.gateway, payload.reference)),
    balances: () => Balances.list,
    refreshBalances: () => Balances.refresh,
    creditHoldings: ({ query }) => inquiry(Credits.list(query)),
    creditSums: () => inquiry(Credits.sums),
    creditMoves: ({ query }) => inquiry(Credits.changes(query)),
    credit: (request) => read(Credits.changesOf(request.query))(request),
    adjustCredit: (request) => change(Credits.adjust(request.payload))(request),
    foreseeCredit: ({ params, payload }) => Credits.foresee(params.id, payload),
    payMethods: read(Payments.methods),
    charging: read(Charging.view),
    waysToPay: read(Ways.tried),
    payMethodKeepers: read(Payments.keepersFor("staff")),
    methodLink: read(MethodLinks.view),
    methodKinds: ({ params }) => Payments.kindsFor(params.id),
    sendMethodLink: (request) => change(MethodLinks.send(request.payload))(request),
    withdrawMethodLink: change(MethodLinks.withdraw),
    keepPayMethod: ({ params, payload }) =>
      explained(Payments.beginKeeping(params.id, payload.gateway, { side: "staff" })).pipe(
        Effect.flatMap(({ begun, note }) => Effect.as(holdNote(note), begun)),
      ),
    arrangePayMethods: (request) => change(Payments.arrange(request.payload))(request),
    editPayMethod: ({ params, payload }) => explained(Payments.edit(params.id, params.method, payload)),
    removePayMethod: ({ params }) => Payments.forget(params.id, params.method),
  }),
);
