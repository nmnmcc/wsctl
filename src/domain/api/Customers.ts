/** The customers, for staff. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import {
  AccountErasure,
  AccountOrigin,
  ContactInput,
  CustomerCard,
  FoundCustomer,
  CustomerChoices,
  CustomerCounts,
  CustomerCountsFilter,
  CustomerEdit,
  CustomerEntry,
  CustomersWanted,
  CustomerOrder,
  CustomersInFile,
  CustomerTotals,
  CustomerView,
  GroupChange,
  GroupInput,
  GroupPrices,
  GroupSaving,
  GroupView,
  NewCustomer,
  PayerChoice,
  Regrouped,
  Regrouping,
  StaffContactView,
} from "../Accounts.ts";
import { Closure, ClosureView, ErasureDay, ErasureView } from "../Closing.ts";
import { Consequences } from "../Consequences.ts";
import { EmailChange } from "../Credentials.ts";
import { AskedField, FieldKey } from "../CustomFields.ts";
import { DuplicateFilter, DuplicatePage } from "../Duplicates.ts";
import { ErrandRequest } from "../Errands.ts";
import { Forbidden, NotFound, Refused, TooMany } from "../Errors.ts";
import { ContactId, CustomerGroupId, CustomerId } from "../Ids.ts";
import { ActivityEntry } from "../Logs.ts";
import { RecordCounts } from "../Logs.ts";
import { AccountComparison, AccountMerger, OpenMerger } from "../Mergers.ts";
import { Page } from "../Page.ts";
import { ShownPassword } from "../Password.ts";
import { Share } from "../Rate.ts";
import { Refusals, some } from "../Several.ts";
import { RegisteredTaxId, TaxIdCheck, TaxIdCheckFilter } from "../TaxId.ts";
import { TaxStanding } from "../TaxRules.ts";
import { TermCounts, TermsChange } from "../Terms.ts";
import { Line, OptionalLine } from "../Text.ts";
import { EntryLink, EntryRequest } from "../Users.ts";
import { OpenCustomerStatus } from "../Vocabulary.ts";
import { AreaOfStaff, Confirmed, NeedsOfStaff, StaffAccess, StaffIdentity, TakesAway } from "./Access.ts";

const error = [Refused, NotFound];
const limited = [...error, TooMany];
const params = { id: CustomerId };
const csv = HttpApiSchema.StreamUint8Array({ contentType: "text/csv" });
const contact = { ...params, contactId: ContactId };

/** Those who write to customers without keeping their accounts have to find them too. */
const writers = { oneOf: ["customers", "billing", "support"] } as const;

export class CustomersApi extends HttpApiGroup.make("customers")
  .add(
    /** The customers, in the order that is wished for, the newest first without a wish. */
    HttpApiEndpoint.get("list", "/customers", {
      query: CustomersWanted,
      success: CustomerOrder.Part(CustomerEntry),
      error,
    }),
    /** How many customers match in each part of the list. */
    HttpApiEndpoint.get("counts", "/customer-counts", {
      query: CustomerCountsFilter,
      success: CustomerCounts,
      error,
    }),
    /** With how many customers something is agreed apart from the others, such as that nothing of theirs is suspended. */
    HttpApiEndpoint.get("terms", "/customer-terms", { success: TermCounts, error }),
    /** Accounts that may belong to the same customer, two by two, the latest of the newer ones first. */
    HttpApiEndpoint.get("duplicates", "/duplicate-customers", {
      query: DuplicateFilter,
      success: DuplicatePage,
      error,
    }),
    /** Says that two accounts do not belong to the same customer, so that they are not listed as duplicates any more. */
    HttpApiEndpoint.put("ignoreDuplicate", "/customers/:id/ignored-duplicates/:otherId", {
      params: { ...params, otherId: CustomerId },
      error,
    }).annotate(NeedsOfStaff, "customers.change"),
    /** Lists two accounts as duplicates again. */
    HttpApiEndpoint.delete("restoreDuplicate", "/customers/:id/ignored-duplicates/:otherId", {
      params: { ...params, otherId: CustomerId },
      error,
    }).annotate(NeedsOfStaff, "customers.change"),
    /** The countries and the products by which the list of customers can be narrowed down. */
    HttpApiEndpoint.get("choices", "/customer-choices", { success: CustomerChoices, error }),
    /** Some customers, or all that match, for a spreadsheet, in the language of whoever asks. */
    HttpApiEndpoint.get("file", "/customer-file", { query: CustomersInFile, success: csv, error }).annotate(
      TakesAway,
      "customers",
    ),
    /** Puts several customers into a group, or takes them out of theirs. The answer names those that were refused. */
    HttpApiEndpoint.post("group", "/customer-groupings", {
      payload: Schema.Struct({ customers: some(CustomerId), ...Regrouping.fields }),
      success: Refusals(CustomerId),
      error,
    }).annotate(NeedsOfStaff, "customers.change"),
    /** Says what customers would pay in another group, or in none, and which terms would end. It changes nothing. */
    HttpApiEndpoint.post("foreseeGrouping", "/customer-groupings/consequences", {
      payload: Schema.Struct({ customers: some(CustomerId), groupId: Regrouping.fields.groupId }),
      success: Schema.Array(Regrouped),
      error,
    }).annotate(NeedsOfStaff, "customers.change"),
    /** Marks several customers as active or inactive. The answer names those that were refused. */
    HttpApiEndpoint.post("markSeveral", "/customer-statuses", {
      payload: Schema.Struct({ customers: some(CustomerId), status: OpenCustomerStatus }),
      success: Refusals(CustomerId),
      error,
    }).annotate(NeedsOfStaff, "customers.change"),
    /**
     * Makes a customer. The account belongs to the person with the address, and somebody new gets a mail in which they
     * choose a password.
     */
    HttpApiEndpoint.post("add", "/customers", { payload: NewCustomer, success: CustomerId, error: limited }).annotate(
      NeedsOfStaff,
      "customers.change",
    ),
    /** The custom fields of customers, as staff fill them in. */
    HttpApiEndpoint.get("fields", "/customer-fields/asked", { success: Schema.Array(AskedField), error }),
    /** A customer: who they are, and what is agreed with them. */
    HttpApiEndpoint.get("get", "/customers/:id", { params, success: CustomerView, error }),
    /**
     * How much staff have on record about a customer: what was done, the mails, the notes and the files. What was done
     * itself is at `/history/Customer/{id}`.
     */
    HttpApiEndpoint.get("recordCounts", "/customers/:id/record-counts", { params, success: RecordCounts, error }),
    /**
     * How the account came to be: who of the staff has made it, or from where and with what somebody has signed up. The log
     * knows it, so there is nothing once its entries of that time are deleted.
     */
    HttpApiEndpoint.get("origin", "/customers/:id/origin", { params, success: Schema.NullOr(AccountOrigin), error }),
    /** What a customer has, has paid and owes. */
    HttpApiEndpoint.get("totals", "/customers/:id/totals", { params, success: CustomerTotals, error }),
    /** Changes what is written down about a customer. What is left out stays as it is. */
    HttpApiEndpoint.patch("edit", "/customers/:id", { params, payload: CustomerEdit, error }).annotate(
      NeedsOfStaff,
      "customers.change",
    ),
    /**
     * Changes what is agreed with a customer apart from all others, such as that they pay no late fees. What is left out
     * stays as it is, and the log has a line for each term that is different now.
     */
    HttpApiEndpoint.patch("agree", "/customers/:id/terms", { params, payload: TermsChange, error }).annotate(
      NeedsOfStaff,
      "customers.change",
    ),
    /**
     * Has everything about the account go to another address. An owner who has never signed in does so with that one
     * from then on, and gets a new invitation.
     */
    HttpApiEndpoint.put("changeEmail", "/customers/:id/email", { params, payload: EmailChange, error: limited })
      .annotate(NeedsOfStaff, "customers.access")
      .middleware(Confirmed),
    /** Marks a customer as active or inactive. An account that was closed is open again then. */
    HttpApiEndpoint.post("mark", "/customers/:id/status", {
      params,
      payload: Schema.Struct({ status: OpenCustomerStatus }),
      error,
    }).annotate(NeedsOfStaff, "customers.change"),
    /** What is still open in the account, and the first day on which it can close. */
    HttpApiEndpoint.get("closure", "/customers/:id/closure", { params, success: ClosureView, error }).annotate(
      NeedsOfStaff,
      "customers.close",
    ),
    /**
     * Has the account close on a day, or changes that. If nothing runs in it and the day is today, it closes at once.
     * Until the day, its services end when what is paid for them ends, and its domains are not renewed any more, for
     * which `services.change` is needed. What is unpaid by then is cancelled. With `erasesOn`, for which
     * `customers.delete` is needed, the customer is erased on that day by itself.
     */
    HttpApiEndpoint.put("close", "/customers/:id/closure", {
      params,
      payload: Closure,
      error,
    })
      .annotate(NeedsOfStaff, "customers.close")
      .middleware(Confirmed),
    /** Says what would come of closing the account like this, or why it would be refused. It changes nothing. */
    HttpApiEndpoint.post("foreseeClosure", "/customers/:id/closure/consequences", {
      params,
      payload: Closure,
      success: Consequences,
      error,
    }).annotate(NeedsOfStaff, "customers.close"),
    /** Lets an account go on that was to close. The services and domains that got an end by that still end. */
    HttpApiEndpoint.delete("keepOpen", "/customers/:id/closure", { params, error }).annotate(
      NeedsOfStaff,
      "customers.close",
    ),
    /** This account and another one beside each other: what each says and has, for whoever is to make one of them. */
    HttpApiEndpoint.get("compare", "/customers/:id/comparison/:otherId", {
      params: { ...params, otherId: CustomerId },
      success: AccountComparison,
      error,
    }),
    /** Says what would come of making one account of the two, or why it would be refused. It changes nothing. */
    HttpApiEndpoint.post("foreseeMerger", "/customers/:id/merger/consequences", {
      params,
      payload: AccountMerger,
      success: Consequences,
      error: limited,
    }).annotate(NeedsOfStaff, "customers.delete"),
    /**
     * Makes one account of this and another one, and answers which it is. Both need the same currency. Where they say
     * different things, `facts` and `answers` tell whose words count. Both owners get a mail. For seven days they can be
     * split again, and until then new invoices are for one of the two alone and take only its credit. After that, open
     * invoices are paid with the credit of both if new ones are too. Whoever owned the other one gets into this one, so
     * it needs `customers.access` too.
     */
    HttpApiEndpoint.post("merge", "/customers/:id/merger", {
      params,
      payload: AccountMerger,
      success: CustomerId,
      error: [...limited, Forbidden],
    })
      .annotate(NeedsOfStaff, "customers.delete")
      .middleware(Confirmed),
    /**
     * The account that this one has taken in, as long as they can be split again, or nothing. As soon as something has
     * to do with both of them, they cannot, and `hindrance` names it.
     */
    HttpApiEndpoint.get("merger", "/customers/:id/merger", { params, success: Schema.NullOr(OpenMerger), error }),
    /**
     * Makes two accounts again of one that has taken in another, and answers which is there again. Each gets back what
     * it had, and what is new goes with what it belongs to. Whoever came in with the other account gets into that one
     * alone. Both owners get a mail.
     */
    HttpApiEndpoint.delete("split", "/customers/:id/merger", { params, success: CustomerId, error })
      .annotate(NeedsOfStaff, "customers.delete")
      .middleware(Confirmed),
    /** How much is erased with the customer, and how much stays in the books. */
    HttpApiEndpoint.get("erasure", "/customers/:id/erasure", { params, success: ErasureView, error }).annotate(
      NeedsOfStaff,
      "customers.delete",
    ),
    /** Says on which day the customer of an account that has closed is erased by itself, or that nobody is. */
    HttpApiEndpoint.put("eraseOn", "/customers/:id/erasure", { params, payload: ErasureDay, error })
      .annotate(NeedsOfStaff, "customers.delete")
      .middleware(Confirmed),
    /**
     * Erases the customer of an account that has closed. The books keep the invoices and payments as they were issued.
     * It cannot be undone.
     */
    HttpApiEndpoint.post("erase", "/customers/:id/erasure", { params, payload: AccountErasure, error })
      .annotate(NeedsOfStaff, "customers.delete")
      .middleware(Confirmed),
    /** Gives the account to one of its contacts, who is its owner from then on. */
    HttpApiEndpoint.put("handOver", "/customers/:id/owner", {
      params,
      payload: Schema.Struct({ contactId: ContactId }),
      error,
    })
      .annotate(NeedsOfStaff, "customers.access")
      .middleware(Confirmed),
    /**
     * Begins a session in the account, as its owner or a member of it would have one, which is over after the time that
     * was asked for. The log and the customer read who it was, and what was changed. Nobody lets anybody else in with
     * it, or gives them more to do.
     */
    HttpApiEndpoint.post("act", "/customers/:id/session", { params, payload: ErrandRequest, error }).annotate(
      NeedsOfStaff,
      "customers.act",
    ),
    /** Makes a link with which a program of the operator, such as a portal, lets someone in whom it knows already. */
    HttpApiEndpoint.post("makeEntryLink", "/customers/:id/entry-links", {
      params,
      payload: EntryRequest,
      success: EntryLink,
      error,
    })
      .annotate(NeedsOfStaff, "customers.access")
      .middleware(Confirmed),
    /** What the customer has agreed to or taken back, and when. */
    HttpApiEndpoint.get("consents", "/customers/:id/consents", {
      params,
      success: Schema.Array(ActivityEntry),
      error,
    }),
    /** Says to whom invoices are written from now on. Their mails still go to the account. */
    HttpApiEndpoint.put("choosePayer", "/customers/:id/payer", { params, payload: PayerChoice, error }).annotate(
      NeedsOfStaff,
      "customers.change",
    ),
    /** Answers with a password that was filled in for a custom field. The log keeps who has seen it. */
    HttpApiEndpoint.post("showPassword", "/customers/:id/fields/:key/password", {
      params: { ...params, key: FieldKey },
      success: ShownPassword,
      error,
    })
      .annotate(NeedsOfStaff, "customers.access")
      .middleware(Confirmed),
    /** Everyone besides the owner who gets into the account or gets mails about it. */
    HttpApiEndpoint.get("contacts", "/customers/:id/contacts", {
      params,
      success: Schema.Array(StaffContactView),
      error,
    }),
    /** Adds a contact to the account, and invites them if they are to sign in. */
    HttpApiEndpoint.post("addContact", "/customers/:id/contacts", {
      params,
      payload: ContactInput,
      success: ContactId,
      error: limited,
    })
      .annotate(NeedsOfStaff, "customers.access")
      .middleware(Confirmed),
    /** Changes who a contact is, what they may do and which mails they get. */
    HttpApiEndpoint.put("editContact", "/customers/:id/contacts/:contactId", {
      params: contact,
      payload: ContactInput,
      error: limited,
    })
      .annotate(NeedsOfStaff, "customers.access")
      .middleware(Confirmed),
    /** Removes a contact, who gets no further into the account. */
    HttpApiEndpoint.delete("removeContact", "/customers/:id/contacts/:contactId", { params: contact, error }).annotate(
      NeedsOfStaff,
      "customers.access",
    ),
    /** Sends a contact who has not signed in yet a new invitation. */
    HttpApiEndpoint.post("inviteContact", "/customers/:id/contacts/:contactId/invitation", {
      params: contact,
      error: limited,
    })
      .annotate(NeedsOfStaff, "customers.access")
      .middleware(Confirmed),
    /**
     * Asks the tax authority at once about a number for which there is no account yet, and says whose it is. Nothing if no
     * authority knows such numbers. An account that is made with the number within the hour has the same answer.
     */
    HttpApiEndpoint.get("findTaxId", "/tax-ids/:number", {
      params: { number: Line },
      success: Schema.NullOr(RegisteredTaxId),
      error: Forbidden,
    }).annotate(NeedsOfStaff, "customers.change"),
    /** Which taxes the customer pays now, or whoever pays for them, and what is known of their number. */
    HttpApiEndpoint.get("taxStanding", "/customers/:id/tax-standing", { params, success: TaxStanding, error }),
    /** What tax authorities have answered about the numbers of the customer, and on which days they did not. */
    HttpApiEndpoint.get("taxIdChecks", "/customers/:id/tax-id-checks", {
      params,
      query: TaxIdCheckFilter,
      success: Page(TaxIdCheck),
      error,
    }),
    /** All of that as a PDF in the language of the installation, to prove why no tax was charged. */
    HttpApiEndpoint.get("taxIdEvidence", "/customers/:id/tax-id-checks/document", {
      params,
      success: HttpApiSchema.StreamUint8Array({ contentType: "application/pdf" }),
      error,
    }),
    /** Asks the authority now. */
    HttpApiEndpoint.post("checkTaxId", "/customers/:id/tax-id-checks", { params, error }).annotate(
      NeedsOfStaff,
      "customers.change",
    ),
    /**
     * The customers with an open account who match, as many as one looks through to choose one. Whoever sees invoices finds
     * them by the number of one as well.
     */
    HttpApiEndpoint.get("cards", "/customer-cards", {
      query: { search: OptionalLine },
      success: Schema.Array(FoundCustomer),
      error,
    }).annotate(NeedsOfStaff, writers),
    /** What tells a customer from others where staff choose one. */
    HttpApiEndpoint.get("card", "/customer-cards/:id", { params, success: CustomerCard, error }).annotate(
      NeedsOfStaff,
      writers,
    ),
    /** The groups of customers. */
    HttpApiEndpoint.get("groups", "/customer-groups", { success: Schema.Array(GroupView), error }),
    /** Says what the discount of each group that has customers takes off in a month, in the currency of the operator. */
    HttpApiEndpoint.get("groupSavings", "/customer-groups/savings", {
      success: Schema.Array(GroupSaving),
      error,
    }).annotate(NeedsOfStaff, "billing"),
    /** Adds a group of customers. */
    HttpApiEndpoint.post("addGroup", "/customer-groups", {
      payload: GroupInput,
      success: CustomerGroupId,
      error,
    }).annotate(NeedsOfStaff, "customers.change"),
    /** A group of customers with what holds for everyone in it. */
    HttpApiEndpoint.get("getGroup", "/customer-groups/:id", {
      params: { id: CustomerGroupId },
      success: GroupView,
      error,
    }),
    /**
     * Says what the customers of a group pay in a month for all that renews, and what they would pay with another discount.
     * It changes nothing.
     */
    HttpApiEndpoint.get("groupPrices", "/customer-groups/:id/prices", {
      params: { id: CustomerGroupId },
      query: { discount: Schema.optionalKey(Schema.FiniteFromString.pipe(Schema.decodeTo(Share))) },
      success: GroupPrices,
      error,
    }).annotate(NeedsOfStaff, "billing"),
    /** Changes a group of customers, and with it what holds for everyone in it from their next invoice on. */
    HttpApiEndpoint.put("editGroup", "/customer-groups/:id", {
      params: { id: CustomerGroupId },
      payload: GroupChange,
      error,
    }).annotate(NeedsOfStaff, "customers.change"),
    /** Deletes a group. Its customers stay, and are in no group then. */
    HttpApiEndpoint.delete("removeGroup", "/customer-groups/:id", { params: { id: CustomerGroupId }, error }).annotate(
      NeedsOfStaff,
      "customers.delete",
    ),
  )
  .annotate(AreaOfStaff, "customers")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
