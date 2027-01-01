/** Invoices, payments and credit, for staff. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { ProvidersHoldings } from "../Balances.ts";
import {
  BillableEdit,
  BillableEntry,
  BillableFilter,
  BillableInput,
  BillableOrder,
  BillablePlanning,
  BillableSums,
  BillableSumsFilter,
  BillableView,
  Payer,
  ProductOffer,
  ProductOfferFilter,
  WorkInput,
} from "../Billables.ts";
import { ClearedElsewhere } from "../Clearances.ts";
import { Collected, Collection } from "../Collecting.ts";
import { Composition } from "../Composing.ts";
import { Consequences } from "../Consequences.ts";
import { Correcting, CorrectingPreview } from "../Correcting.ts";
import {
  CorrectionSummary,
  CorrectionSummaryFilter,
  CreditNoteInput,
  DebitNoteInput,
  StaffCorrectionEntry,
  StaffCorrectionFilter,
  StaffCorrectionSelection,
} from "../Corrections.ts";
import {
  CreditChange,
  CreditFilter,
  CreditHoldingFilter,
  CreditHoldings,
  CreditMove,
  CreditMoveFilter,
  CreditSums,
  StaffCreditEntryView,
} from "../Credit.ts";
import { Debtor, DebtorFilter, DebtorOrder, Reminder, ReminderPreview } from "../Debtors.ts";
import {
  Answer,
  DisputeCounts,
  DisputeCountsFilter,
  DisputeEntry,
  DisputeFilter,
  DisputeOrder,
  DisputeSelection,
  EvidenceKind,
} from "../Disputes.ts";
import { DisputeView } from "../DisputeView.ts";
import { Forbidden, NotFound, Refused, TooMany } from "../Errors.ts";
import { Holding } from "../Hold.ts";
import {
  ActivityId,
  BillableId,
  ClearanceId,
  CorrectionId,
  CustomerId,
  DisputeId,
  InvoiceId,
  PayMethodId,
  PayoutRequestId,
  TransactionId,
} from "../Ids.ts";
import { InvoiceCourse } from "../InvoiceCourse.ts";
import {
  DueInvoicing,
  DraftEdit,
  Issuance,
  InvoiceMerger,
  InvoiceOrder,
  InvoiceReplacement,
  InvoiceSplit,
  InvoiceSums,
  InvoiceSumsFilter,
  StaffInvoiceEntry,
  InvoicesWanted,
  StaffInvoiceView,
  WayChoice,
  Withdrawal,
} from "../Invoices.ts";
import { ActivityEntry } from "../Logs.ts";
import { KeepingKinds, MethodLinkInput, MethodLinkView } from "../MethodLinks.ts";
import { BookkeeperName, GatewayName } from "../Modules.ts";
import { inParts, Page } from "../Page.ts";
import { PaymentLink, StaffPaymentLinkInput } from "../PaymentLinks.ts";
import { FoundPayment, PaymentSought } from "../PaymentLookup.ts";
import {
  MoneyIn,
  MoneyOut,
  Keepers,
  Keeping,
  OwnCharging,
  PayMethodEdit,
  PayMethodOrder,
  PayMethodView,
  ReceivedPayment,
  Refund,
  RefundOutcome,
  TransactionCorrection,
  TransactionEdit,
  TransactionEntry,
  TransactionCounts,
  TransactionCountsFilter,
  TransactionsWanted,
  TransactionSums,
  TransactionSumsFilter,
  TransactionView,
  WaysTried,
} from "../Payments.ts";
import { PayoutPayment, PayoutRefusal, PayoutRequestFilter, PayoutRequestView } from "../Payouts.ts";
import { DeliveryView } from "../Peppol.ts";
import { UpcomingRenewals } from "../Renewals.ts";
import { Refusals, some } from "../Several.ts";
import { InvoiceSimulation, MovedSuspension, MovedSuspensionFilter } from "../Simulation.ts";
import { EarlierDocuments } from "../Submissions.ts";
import { OwnTemplateName } from "../Templates.ts";
import { LinesInput, LinesSum } from "../WrittenLines.ts";
import { AreaOfStaff, NeedsOfStaff, StaffAccess, StaffIdentity, TakesAway } from "./Access.ts";
import { Download, FilesFor, OnlyFiles, UploadLimit } from "./Files.ts";

const error = [Refused, NotFound];
const limited = [...error, TooMany];
const invoice = { id: InvoiceId };
const clearance = { id: ClearanceId };
/** There is one file of each kind with a dispute. */
const evidence = { id: DisputeId, kind: EvidenceKind };
const invoices = some(InvoiceId);
/** What is done to each of several invoices. Those that were refused are left as they were. */
const several = { success: Refusals(InvoiceId), error };
const billables = Schema.Struct({ billables: some(BillableId) });
/** The same for billable items. */
const severalItems = { success: Refusals(BillableId), error };
const customer = { id: CustomerId };
const billable = { id: BillableId };
const payMethod = { id: CustomerId, method: PayMethodId };
const payoutRequest = { id: PayoutRequestId };

export class StaffBillingApi extends HttpApiGroup.make("staffBilling")
  .add(
    /** The invoices, the newest first. Of those that are unpaid it says how they are to be paid and what comes next. */
    HttpApiEndpoint.get("invoices", "/invoices", {
      query: InvoicesWanted,
      success: InvoiceOrder.Part(StaffInvoiceEntry),
      error,
    }),
    /** How many invoices are unpaid, overdue, on hold or drafts, and what is owed for those that match. */
    HttpApiEndpoint.get("invoiceSums", "/invoice-sums", {
      query: InvoiceSumsFilter,
      success: InvoiceSums,
      error,
    }),
    /** All invoices that match, for a spreadsheet, in the language of whoever asks. */
    HttpApiEndpoint.get("invoiceFile", "/invoice-file", {
      query: InvoiceSumsFilter,
      success: HttpApiSchema.StreamUint8Array({ contentType: "text/csv" }),
      error,
    }).annotate(TakesAway, "invoices"),
    /**
     * Puts one invoice together from what waits to be invoiced, what is renewed before its time, and lines of its own, and
     * issues it or keeps it as a draft.
     */
    HttpApiEndpoint.post("addInvoice", "/customers/:id/invoices", {
      params: customer,
      payload: Composition,
      success: InvoiceId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Shows such an invoice as it would be issued, with its taxes. It changes nothing. */
    HttpApiEndpoint.post("previewInvoice", "/customers/:id/invoices/preview", {
      params: customer,
      payload: Composition,
      success: StaffInvoiceView,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** An invoice with its lines, its payments, and whether it is held. */
    HttpApiEndpoint.get("invoice", "/invoices/:id", { params: invoice, success: StaffInvoiceView, error }),
    /**
     * What is done about an unpaid invoice on which day if nobody ever pays it, by the rules that hold and by those that
     * wait in the draft. It is only counted out: nobody gets a mail, and nothing is charged.
     */
    HttpApiEndpoint.get("simulateInvoice", "/invoices/:id/simulation", {
      params: invoice,
      success: InvoiceSimulation,
      error,
    }),
    /**
     * The unpaid invoices whose services the draft of the rules, or an older version of them, would have suspended on another
     * day, or not at all, the newest first.
     */
    HttpApiEndpoint.get("movedSuspensions", "/moved-suspensions", {
      query: MovedSuspensionFilter,
      success: Page(MovedSuspension),
      error,
    }),
    /** How the invoice is paid, what was done about it and tried in vain, and what comes next if nobody pays it. */
    HttpApiEndpoint.get("invoiceCourse", "/invoices/:id/course", { params: invoice, success: InvoiceCourse, error }),
    /** What has happened to the invoice, the latest first: attempts to pay it, and what staff and wsctl did with it. */
    HttpApiEndpoint.get("invoiceLog", "/invoices/:id/log", {
      params: invoice,
      query: inParts(ActivityId),
      success: Page(ActivityEntry),
      error,
    }),
    /** How the invoice and its credit and debit notes went through Peppol. */
    HttpApiEndpoint.get("deliveries", "/invoices/:id/deliveries", {
      params: invoice,
      success: Schema.Array(DeliveryView),
      error,
    }),
    /**
     * Tells the national system for invoices once more of an invoice, credit note or debit note that it has refused, with a
     * file made of the settings of now, or at once of one that waits. It asks the system about one that is there already.
     */
    HttpApiEndpoint.post("clearAgain", "/clearances/:id/again", { params: clearance, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /**
     * Notes that the system has the document, under which number, as somebody has entered it there by hand. The customer can
     * have it from then on.
     */
    HttpApiEndpoint.post("clearedElsewhere", "/clearances/:id/elsewhere", {
      params: clearance,
      payload: ClearedElsewhere,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * Has a program for accounting get the invoices, credit notes and debit notes since a day that it does not have yet, the
     * payments since then of those that it has, and what it did not take. Later ones go there by themselves. Answers how many
     * documents these are, also those of which only a payment was missing. They go there one after the other.
     */
    HttpApiEndpoint.post("submitEarlier", "/bookkeepers/:bookkeeper/submissions", {
      params: { bookkeeper: BookkeeperName },
      payload: EarlierDocuments,
      success: Schema.Int,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * Changes a draft, or a proforma that is not paid. Answers its ID, which is a new one for a draft that another customer
     * gets.
     */
    HttpApiEndpoint.put("editInvoice", "/invoices/:id", {
      params: invoice,
      payload: DraftEdit,
      success: InvoiceId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * Issues a draft, which gets its number. If the operator wants that, it is a proforma until it is paid, and can
     * still change. Answers its ID, as `editInvoice` does.
     */
    HttpApiEndpoint.post("issueInvoice", "/invoices/:id/issue", {
      params: invoice,
      payload: Issuance,
      success: InvoiceId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Writes a draft with the same lines. */
    HttpApiEndpoint.post("copyInvoice", "/invoices/:id/copies", {
      params: invoice,
      success: InvoiceId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Issues an invoice as it should have been, and takes the old one back with a credit note. */
    HttpApiEndpoint.post("replaceInvoice", "/invoices/:id/replacements", {
      params: invoice,
      payload: InvoiceReplacement,
      success: InvoiceId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Moves lines of a draft to a draft of their own. */
    HttpApiEndpoint.post("splitInvoice", "/invoices/:id/parts", {
      params: invoice,
      payload: InvoiceSplit,
      success: InvoiceId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Issues one invoice in place of several that are unpaid. */
    HttpApiEndpoint.post("mergeInvoices", "/customers/:id/merged-invoices", {
      params: customer,
      payload: InvoiceMerger,
      success: InvoiceId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Asks for one payment of several invoices, which all stay. */
    HttpApiEndpoint.post("gatherInvoices", "/customers/:id/joint-payments", {
      params: customer,
      payload: StaffPaymentLinkInput,
      success: PaymentLink,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** The work that goes on invoices, also what was on one already. What nobody has decided on comes first. */
    HttpApiEndpoint.get("billables", "/billables", {
      query: BillableFilter,
      success: BillableOrder.Part(BillableEntry),
      error,
    }),
    /** How much of such work is not planned, planned or invoiced, what it comes to, and who noted any of it. */
    HttpApiEndpoint.get("billableSums", "/billable-sums", { query: BillableSumsFilter, success: BillableSums, error }),
    /** All such work that matches, for a spreadsheet, in the language of whoever asks. */
    HttpApiEndpoint.get("billableFile", "/billable-file", {
      query: BillableSumsFilter,
      success: HttpApiSchema.StreamUint8Array({ contentType: "text/csv" }),
      error,
    }).annotate(TakesAway, "billables"),
    /** Who pays for work that is about to be noted: in which currency, with which taxes, and when they get an invoice. */
    HttpApiEndpoint.get("payer", "/customers/:id/payer", { params: customer, success: Payer, error }),
    /** Notes work that is to be on an invoice of the customer. */
    HttpApiEndpoint.post("addBillable", "/customers/:id/billables", {
      params: customer,
      payload: BillableInput,
      success: BillableId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * Notes the hours of several days at once, such as those of a week. Each line becomes a billable item, whose IDs come
     * in the same order, and all of them are invoiced as the plan says.
     */
    HttpApiEndpoint.post("addWork", "/customers/:id/work", {
      params: customer,
      payload: WorkInput,
      success: Schema.Array(BillableId),
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Work that will be on an invoice, or is: its next days, and the invoices that it was on. */
    HttpApiEndpoint.get("billable", "/billables/:id", { params: billable, success: BillableView, error }),
    /** Changes work for the invoices that follow. Those that it was on stay as they are. */
    HttpApiEndpoint.put("editBillable", "/billables/:id", { params: billable, payload: BillableEdit, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** Has work not be invoiced any more. The invoices that it was on stay as they are, and it can be planned again. */
    HttpApiEndpoint.delete("stopBillable", "/billables/:id/plan", { params: billable, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** Deletes work that is on no invoice yet. */
    HttpApiEndpoint.delete("removeBillable", "/billables/:id", { params: billable, error }).annotate(
      NeedsOfStaff,
      "billing.delete",
    ),
    /** Deletes several billable items that are on no invoice yet. */
    HttpApiEndpoint.post("removeBillables", "/billable-removals", { payload: billables, ...severalItems }).annotate(
      NeedsOfStaff,
      "billing.delete",
    ),
    /** Invoices several billable items at once, whatever is planned, with one invoice for each customer. */
    HttpApiEndpoint.post("invoiceBillables", "/billable-invoices", { payload: billables, ...severalItems }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** Has several billable items be invoiced on a day, or with the next invoice of their customers. */
    HttpApiEndpoint.post("planBillables", "/billable-plans", { payload: BillablePlanning, ...severalItems }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** What each product costs, to write it on an invoice or a quote by hand. */
    HttpApiEndpoint.get("productOffers", "/product-offers", {
      query: ProductOfferFilter,
      success: Schema.Array(ProductOffer),
      error,
    }),
    /** What the customer keeps, and what will be invoiced for it next. */
    HttpApiEndpoint.get("renewals", "/customers/:id/renewals", { params: customer, success: UpcomingRenewals, error }),
    /** Invoices at once what the daily work would invoice today. */
    HttpApiEndpoint.post("invoiceDue", "/customers/:id/due-invoices", {
      params: customer,
      payload: DueInvoicing,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Deletes a draft as if it had never been written. An invoice that was issued stays. */
    HttpApiEndpoint.delete("removeDraft", "/invoices/:id", { params: invoice, error }).annotate(
      NeedsOfStaff,
      "billing.delete",
    ),
    /** Cancels an invoice that is not paid. */
    HttpApiEndpoint.post("cancelInvoice", "/invoices/:id/cancellation", {
      params: invoice,
      payload: Withdrawal,
      error: [...error, Forbidden],
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * Says what it would bring with it to cancel an invoice: which orders would go with it, and what would become credit.
     * It changes nothing.
     */
    HttpApiEndpoint.post("foreseeCancellation", "/invoices/:id/cancellation/consequences", {
      params: invoice,
      payload: Withdrawal,
      success: Consequences,
      error: [...error, Forbidden],
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Takes back chosen lines of an invoice that was issued, or parts of them. */
    HttpApiEndpoint.post("addCreditNote", "/invoices/:id/credit-notes", {
      params: invoice,
      payload: CreditNoteInput,
      success: CorrectionId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Adds something to an invoice that was issued. */
    HttpApiEndpoint.post("addDebitNote", "/invoices/:id/debit-notes", {
      params: invoice,
      payload: DebitNoteInput,
      success: CorrectionId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Says what lines come to for whoever is to pay them, before they are an invoice or a quote. */
    HttpApiEndpoint.post("sumLines", "/lines/sum", { payload: LinesInput, success: LinesSum, error }).annotate(
      NeedsOfStaff,
      "billing",
    ),
    /**
     * Shows the note, and the new invoice if one takes the place of this one, as they would be issued, with their taxes, and
     * says what comes of it. It changes nothing.
     */
    HttpApiEndpoint.post("previewCorrection", "/invoices/:id/corrections/preview", {
      params: invoice,
      payload: Correcting,
      success: CorrectingPreview,
      error: [...error, Forbidden],
    }).annotate(NeedsOfStaff, "billing.change"),
    /** The credit notes and debit notes, the newest first. */
    HttpApiEndpoint.get("corrections", "/corrections", {
      query: StaffCorrectionFilter,
      success: Page(StaffCorrectionEntry),
      error,
    }),
    /** How many credit notes and debit notes there are, from which years, and who has issued them. */
    HttpApiEndpoint.get("correctionSummary", "/correction-summary", {
      query: CorrectionSummaryFilter,
      success: CorrectionSummary,
      error,
    }),
    /** All credit notes and debit notes that match, as a CSV file. */
    HttpApiEndpoint.get("correctionFile", "/correction-file", {
      query: StaffCorrectionSelection,
      success: HttpApiSchema.StreamUint8Array({ contentType: "text/csv" }),
      error,
    }).annotate(TakesAway, "corrections"),
    /** Chooses the payment provider through which the invoice is paid and charged. */
    HttpApiEndpoint.put("chooseWay", "/invoices/:id/way", { params: invoice, payload: WayChoice, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** Lets reminders, charges, fees and suspensions go on for an invoice that was on hold. */
    HttpApiEndpoint.delete("releaseInvoice", "/invoices/:id/hold", { params: invoice, error }).annotate(
      NeedsOfStaff,
      "billing.delete",
    ),
    /** Sends the invoice again, or the receipt if it is paid. */
    HttpApiEndpoint.post("resendInvoice", "/invoices/:id/mails", { params: invoice, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** The customers with overdue invoices, those who have been late for longest first. */
    HttpApiEndpoint.get("debtors", "/debtors", { query: DebtorFilter, success: DebtorOrder.Part(Debtor), error }),
    /** Reminds the customers of some unpaid invoices. Each gets one mail about all of theirs. */
    HttpApiEndpoint.post("remind", "/reminders", {
      payload: Schema.Struct({ invoices, ...Reminder.fields }),
      ...several,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** The templates of the operator's own that a reminder can have: those about an invoice that need no more than one tells. */
    HttpApiEndpoint.get("reminderTemplates", "/reminders/templates", {
      success: Schema.Array(OwnTemplateName),
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Sends nothing. It says what such reminders would bring with them, and whom they would reach. */
    HttpApiEndpoint.post("foreseeReminders", "/reminders/consequences", {
      payload: Schema.Struct({ invoices, ...Reminder.fields }),
      success: ReminderPreview,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Sends the mails of several invoices again, one mail for each. */
    HttpApiEndpoint.post("resendSeveral", "/invoice-mails", {
      payload: Schema.Struct({ invoices }),
      ...several,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * Leaves unpaid invoices alone: up to a later due day, up to the day by which a payment should have arrived, or for as
     * long as somebody else collects them. Meanwhile there are no reminders, charges or late fees, and nothing is suspended.
     */
    HttpApiEndpoint.post("hold", "/invoice-holds", {
      payload: Schema.Struct({ invoices, ...Holding.fields }),
      ...several,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Holds nothing. It says what that would bring with it. */
    HttpApiEndpoint.post("foreseeHold", "/invoice-holds/consequences", {
      payload: Schema.Struct({ invoices, ...Holding.fields }),
      success: Consequences,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * Charges several invoices now with the payment methods that their customers keep for that, as on the day on which
     * they are charged by themselves. What comes of it is told at each invoice.
     */
    HttpApiEndpoint.post("chargeSeveral", "/invoice-charges", {
      payload: Schema.Struct({ invoices }),
      ...several,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Suspends the services that several overdue invoices are for, as on the day on which that happens by itself. */
    HttpApiEndpoint.post("suspendSeveral", "/invoice-suspensions", {
      payload: Schema.Struct({ invoices }),
      ...several,
    }).annotate(NeedsOfStaff, "services.commands"),
    /** Cancels several invoices that are not paid, all for one reason. */
    HttpApiEndpoint.post("cancelSeveral", "/invoice-cancellations", {
      payload: Schema.Struct({ invoices, ...Withdrawal.fields }),
      ...several,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Enters a payment that has arrived, such as a bank transfer. */
    HttpApiEndpoint.post("addPayment", "/invoices/:id/payments", {
      params: invoice,
      payload: ReceivedPayment,
      success: TransactionId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Says what such a payment would bring with it. It changes nothing. */
    HttpApiEndpoint.post("foreseePayment", "/invoices/:id/payments/consequences", {
      params: invoice,
      payload: ReceivedPayment,
      success: Consequences,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * Has an unpaid invoice paid, or a part of it: charges a kept payment method, takes it from the credit, or makes a link
     * with which anybody can pay the rest.
     */
    HttpApiEndpoint.post("collect", "/invoices/:id/collections", {
      params: invoice,
      payload: Collection,
      success: Collected,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Says what that would bring with it if the money comes. It changes nothing. */
    HttpApiEndpoint.post("foreseeCollection", "/invoices/:id/collections/consequences", {
      params: invoice,
      payload: Collection,
      success: Consequences,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** The payments and refunds, the newest first. */
    HttpApiEndpoint.get("transactions", "/transactions", {
      query: TransactionsWanted,
      success: Page(TransactionEntry),
      error,
    }),
    /** How many payments and refunds there are in each state. */
    HttpApiEndpoint.get("transactionCounts", "/transaction-counts", {
      query: TransactionCountsFilter,
      success: TransactionCounts,
      error,
    }),
    /** All payments and refunds that match, for a spreadsheet, in the language of whoever asks. */
    HttpApiEndpoint.get("transactionFile", "/transaction-file", {
      query: TransactionSumsFilter,
      success: HttpApiSchema.StreamUint8Array({ contentType: "text/csv" }),
      error,
    }).annotate(TakesAway, "transactions"),
    /** What came in and went out of the money that matches, for each currency by itself. */
    HttpApiEndpoint.get("transactionSums", "/transaction-sums", {
      query: TransactionSumsFilter,
      success: Schema.Array(TransactionSums),
      error,
    }),
    /** A payment or a refund, and to what it went. */
    HttpApiEndpoint.get("transaction", "/transactions/:id", {
      params: { id: TransactionId },
      success: TransactionView,
      error,
    }),
    /** Changes what was entered by hand of a payment or a refund. */
    HttpApiEndpoint.put("editTransaction", "/transactions/:id", {
      params: { id: TransactionId },
      payload: TransactionEdit,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * Puts right what staff have noted of a payment, or of money that was paid to the customer. If it was another amount or
     * for something else, it is taken out of the books and noted anew, and both stay there. The answer is the entry that
     * counts from now on.
     */
    HttpApiEndpoint.post("correctTransaction", "/transactions/:id/corrections", {
      params: { id: TransactionId },
      payload: TransactionCorrection,
      success: TransactionId,
      error,
    }).annotate(NeedsOfStaff, "billing.refunds"),
    /** Says what such a correction of a payment would bring with it. It changes nothing. */
    HttpApiEndpoint.post("foreseeCorrection", "/transactions/:id/corrections/consequences", {
      params: { id: TransactionId },
      payload: TransactionCorrection,
      success: Consequences,
      error,
    }).annotate(NeedsOfStaff, "billing.refunds"),
    /** Notes money that has arrived, for several invoices or for none. */
    HttpApiEndpoint.post("receiveMoney", "/customers/:id/payments", {
      params: customer,
      payload: MoneyIn,
      success: TransactionId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Notes money that was paid to the customer for no invoice. */
    HttpApiEndpoint.post("payMoneyOut", "/customers/:id/payouts", {
      params: customer,
      payload: MoneyOut,
      success: TransactionId,
      error,
    }).annotate(NeedsOfStaff, "billing.refunds"),
    /**
     * Pays back a payment or a part of it, turns it into credit, or notes that it was paid back otherwise. The answer
     * says whether that is booked already.
     */
    HttpApiEndpoint.post("refund", "/transactions/:id/refunds", {
      params: { id: TransactionId },
      payload: Refund,
      success: RefundOutcome,
      error,
    }).annotate(NeedsOfStaff, "billing.refunds"),
    /**
     * Says what it would bring with it to pay something back: the credit note, what is owed again, and what becomes credit.
     * It changes nothing, and no payment provider is asked.
     */
    HttpApiEndpoint.post("foreseeRefund", "/transactions/:id/refunds/consequences", {
      params: { id: TransactionId },
      payload: Refund,
      success: Consequences,
      error,
    }).annotate(NeedsOfStaff, "billing.refunds"),
    /** The payment providers at which payments can be looked up, also those through which nobody can pay any more. */
    HttpApiEndpoint.get("lookupProviders", "/payment-lookups", { success: Schema.Array(GatewayName), error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** Asks a payment provider about a payment, and says what of it is in the books. It changes nothing. */
    HttpApiEndpoint.get("lookUpPayment", "/payment-lookups/:gateway", {
      params: { gateway: GatewayName },
      query: PaymentSought,
      success: FoundPayment,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * Books what the provider says has moved of such a payment, as if it had just told it by itself: the payment, what was
     * paid back of it, and its disputes. What is booked already stays as it is.
     */
    HttpApiEndpoint.post("bookPayment", "/payment-lookups/:gateway", {
      params: { gateway: GatewayName },
      payload: PaymentSought,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Takes money out of the books that never moved. The invoices that it paid are owed again. */
    HttpApiEndpoint.post("strikePayment", "/transactions/:id/strikes", {
      params: { id: TransactionId },
      error,
    }).annotate(NeedsOfStaff, "billing.refunds"),
    /** The payments that somebody has disputed at their bank, those that have to be answered first before the others. */
    HttpApiEndpoint.get("disputes", "/disputes", {
      query: DisputeFilter,
      success: DisputeOrder.Part(DisputeEntry),
      error,
    }).annotate(NeedsOfStaff, "billing.disputes"),
    /** How many disputes there are in each state. */
    HttpApiEndpoint.get("disputeCounts", "/dispute-counts", {
      query: DisputeCountsFilter,
      success: DisputeCounts,
      error,
    }).annotate(NeedsOfStaff, "billing.disputes"),
    /** All disputes that match, for a spreadsheet, in the language of whoever asks. */
    HttpApiEndpoint.get("disputeFile", "/dispute-file", {
      query: DisputeSelection,
      success: HttpApiSchema.StreamUint8Array({ contentType: "text/csv" }),
      error,
    })
      .annotate(NeedsOfStaff, "billing.disputes")
      .annotate(TakesAway, "disputes"),
    /** A dispute, with a first draft of its evidence until staff write their own. */
    HttpApiEndpoint.get("dispute", "/disputes/:id", {
      params: { id: DisputeId },
      success: DisputeView,
      error,
    }).annotate(NeedsOfStaff, "billing.disputes"),
    /** Gives the payment provider evidence for the bank. Submitted, it can change no more. */
    HttpApiEndpoint.put("answerDispute", "/disputes/:id/evidence", {
      params: { id: DisputeId },
      payload: Answer,
      error,
    }).annotate(NeedsOfStaff, "billing.disputes.answer"),
    /**
     * Keeps a file with a dispute, in the place of one that shows the same. It takes a form with the field `files` and one file
     * in it. The file goes to the bank together with the evidence, once that is submitted.
     */
    HttpApiEndpoint.put("keepEvidenceFile", "/disputes/:id/files/:kind", {
      params: evidence,
      payload: OnlyFiles,
      error,
    })
      .annotate(NeedsOfStaff, "billing.disputes.answer")
      .annotate(FilesFor, "downloads")
      .middleware(UploadLimit),
    /** A file that is kept with a dispute. */
    HttpApiEndpoint.get("evidenceFile", "/disputes/:id/files/:kind", {
      params: evidence,
      success: Download,
      error,
    }).annotate(NeedsOfStaff, "billing.disputes"),
    /** Takes a file away that has not gone to the bank yet. */
    HttpApiEndpoint.delete("removeEvidenceFile", "/disputes/:id/files/:kind", { params: evidence, error }).annotate(
      NeedsOfStaff,
      "billing.disputes.answer",
    ),
    /** What it would bring with it that a dispute is given up. It changes nothing. */
    HttpApiEndpoint.post("foreseeAcceptance", "/disputes/:id/acceptance/consequences", {
      params: { id: DisputeId },
      success: Consequences,
      error,
    }).annotate(NeedsOfStaff, "billing.disputes.close"),
    /** Gives a dispute up: the payer keeps the money, and the payment leaves the books. */
    HttpApiEndpoint.post("acceptDispute", "/disputes/:id/acceptance", {
      params: { id: DisputeId },
      error,
    }).annotate(NeedsOfStaff, "billing.disputes.close"),
    /** The requests of customers to have money sent to their bank account, the newest first. */
    HttpApiEndpoint.get("payoutRequests", "/payout-requests", {
      query: PayoutRequestFilter,
      success: Page(PayoutRequestView),
      error,
    }),
    /** Such a request, with the bank account. */
    HttpApiEndpoint.get("payoutRequest", "/payout-requests/:id", {
      params: payoutRequest,
      success: PayoutRequestView,
      error,
    }),
    /** Books what staff have sent themselves. The customer gets a mail. */
    HttpApiEndpoint.post("payRequest", "/payout-requests/:id/payment", {
      params: payoutRequest,
      payload: PayoutPayment,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Declines a request. The customer has the credit or the commission again, and gets a mail with the reason. */
    HttpApiEndpoint.post("declineRequest", "/payout-requests/:id/refusal", {
      params: payoutRequest,
      payload: PayoutRefusal,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * What the payment providers hold, as they told it within the last quarter of an hour, and which payments and
     * disputes keep it there. A provider that does not answer has what it told before, with the reason.
     */
    HttpApiEndpoint.get("balances", "/balances", { success: ProvidersHoldings, error }).annotate(
      NeedsOfStaff,
      "billing.balances",
    ),
    /** Asks the payment providers for their balances now. */
    HttpApiEndpoint.post("refreshBalances", "/balances/refresh", { error }).annotate(NeedsOfStaff, "billing.balances"),
    /** The customers who have credit, with what gave it to them and what takes it next. */
    HttpApiEndpoint.get("creditHoldings", "/credit", { query: CreditHoldingFilter, success: CreditHoldings, error }),
    /** What the credit of all customers comes to, and what this month has brought and taken. */
    HttpApiEndpoint.get("creditSums", "/credit-sums", { success: CreditSums, error }),
    /** The changes of the credit of all customers, the newest first. */
    HttpApiEndpoint.get("creditMoves", "/credit-changes", {
      query: CreditMoveFilter,
      success: Page(CreditMove),
      error,
    }),
    /** The changes of the credit of a customer, the newest first. */
    HttpApiEndpoint.get("credit", "/customers/:id/credit", {
      params: customer,
      query: CreditFilter,
      success: Page(StaffCreditEntryView),
      error,
    }),
    /** Gives a customer credit, takes some of it, or has them pay for it. If there is an invoice for it, it is told. */
    HttpApiEndpoint.post("adjustCredit", "/customers/:id/credit", {
      params: customer,
      payload: CreditChange,
      success: Schema.NullOr(InvoiceId),
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Says what such a change of the credit would bring with it. It changes nothing. */
    HttpApiEndpoint.post("foreseeCredit", "/customers/:id/credit/consequences", {
      params: customer,
      payload: CreditChange,
      success: Consequences,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** The payment methods that are kept for a customer. */
    HttpApiEndpoint.get("payMethods", "/customers/:id/payment-methods", {
      params: customer,
      success: Schema.Array(PayMethodView),
      error,
    }),
    /** How the invoices of a customer are paid by themselves, which the customer decides. */
    HttpApiEndpoint.get("charging", "/customers/:id/charging", { params: customer, success: OwnCharging, error }),
    /** The ways to pay that are in use, in the order in which customers see them, with what keeps any from a customer. */
    HttpApiEndpoint.get("waysToPay", "/customers/:id/ways-to-pay", { params: customer, success: WaysTried, error }),
    /** The payment providers with which a payment method can be kept for a customer. */
    HttpApiEndpoint.get("payMethodKeepers", "/customers/:id/payment-method-keepers", {
      params: customer,
      success: Keepers,
      error,
    }),
    /** Begins to keep a payment method for a customer: where it is given, which may be on a page of the processor. */
    HttpApiEndpoint.post("keepPayMethod", "/customers/:id/payment-methods", {
      params: customer,
      payload: Schema.Struct({ gateway: GatewayName }),
      success: Keeping,
      error: limited,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** What a customer can be asked for with a link to leave a payment method, and the link that is good already. */
    HttpApiEndpoint.get("methodLink", "/customers/:id/method-link", {
      params: customer,
      success: MethodLinkView,
      error,
    }),
    /**
     * The payment providers that keep several kinds of payment method for the customer, as the providers say now. One
     * that does not answer is left out.
     */
    HttpApiEndpoint.get("methodKinds", "/customers/:id/method-link/kinds", {
      params: customer,
      success: Schema.Array(KeepingKinds),
      error,
    }),
    /**
     * Sends somebody of the account a mail with a link, with which they leave a payment method without signing in. A
     * link that was sent before is good no more.
     */
    HttpApiEndpoint.post("sendMethodLink", "/customers/:id/method-link", {
      params: customer,
      payload: MethodLinkInput,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Takes the link back that is good. */
    HttpApiEndpoint.delete("withdrawMethodLink", "/customers/:id/method-link", { params: customer, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** Decides in which order the payment methods of a customer are charged. */
    HttpApiEndpoint.put("arrangePayMethods", "/customers/:id/payment-methods/order", {
      params: customer,
      payload: PayMethodOrder,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Changes the name of a payment method, its billing address, or until when its card is valid. */
    HttpApiEndpoint.patch("editPayMethod", "/customers/:id/payment-methods/:method", {
      params: payMethod,
      payload: PayMethodEdit,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Forgets a payment method, here and at the payment provider. */
    HttpApiEndpoint.delete("removePayMethod", "/customers/:id/payment-methods/:method", {
      params: payMethod,
      error,
    }).annotate(NeedsOfStaff, "billing.delete"),
  )
  .annotate(AreaOfStaff, "billing")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
