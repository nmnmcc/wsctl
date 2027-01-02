/** The accounts of customers: what they say about themselves, what staff note, and who else may use them. */
import { Array, Schema, SchemaIssue, Struct } from "effect";

import { Address, addressIn, Whereabouts } from "./Address.ts";
import { orAllBut, SomeDays } from "./AllBut.ts";
import { Amount, Price } from "./Amount.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { Cart } from "./Cart.ts";
import { Closure } from "./Closing.ts";
import { OpenRequest, PermissionGrant, Rights, RightsForm } from "./ContactRights.ts";
import { FirstKey } from "./Credentials.ts";
import { Answers, FilledField } from "./CustomFields.ts";
import { OpenDispute } from "./Disputes.ts";
import { Receiving } from "./Electronic.ts";
import { ContactId, CustomerGroupId, CustomerId, ProductId, UserId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { GatewayName } from "./Modules.ts";
import { Currency, Money } from "./Money.ts";
import { OwnAmount } from "./OwnAmount.ts";
import { ordering } from "./Page.ts";
import { ChargeDay } from "./Payments.ts";
import { Phone, reachable } from "./Phone.ts";
import { Share } from "./Rate.ts";
import { CustomerName, GroupName, InvoiceName } from "./Reference.ts";
import { SignUp } from "./Sessions.ts";
import { some } from "./Several.ts";
import { ofLate } from "./Since.ts";
import { fitsAddress, TaxIdState } from "./TaxId.ts";
import { GroupTerm, GroupTerms, Term, Terms } from "./Terms.ts";
import { AcceptedTerms, AcceptingTerms } from "./TermsOfService.ts";
import {
  CountryCode,
  CurrencyCode,
  Email,
  HostName,
  Line,
  OptionalCode,
  OptionalLine,
  Reading,
  ZoneName,
} from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";
import { Means } from "./Users.ts";
import { usually } from "./Usual.ts";
import {
  AccountMailKind,
  ContactPermission,
  ContactState,
  CustomerStatus,
  LockableField,
  NamedSet,
  NewsChoice,
  type ProfileField,
} from "./Vocabulary.ts";

const profile = {
  /** The whole name, written as its bearer writes it. */
  name: Line,
  /** How the name is read, by which names in Japanese are put in order. Whoever knows of none leaves it out. */
  reading: Reading.pipe(usually("")),
  company: OptionalLine,
  address: Schema.NullOr(Whereabouts),
  phone: Schema.NullOr(Phone),
  taxId: OptionalCode,
  language: Language,
  /** Where the customer lives, if that is not where the operator does. */
  timeZone: Schema.NullOr(ZoneName),
  /** How many mails with news and offers are welcome. */
  marketing: NewsChoice,
};

/** What is written down about somebody at an address, which says how their phone number is dialled and what their tax ID is. */
export const located = <
  S extends Parameters<typeof reachable>[0] & { readonly Type: Parameters<typeof fitsAddress.run>[0] },
>(
  record: S,
) => reachable(record).check(fitsAddress);

/** What a customer says about themselves. */
export const Profile = located(Schema.Struct(profile));
export type Profile = typeof Profile.Type;

/** What an account is called to anybody else than its owner: as its company, if it is for one. */
export const accountName = ({ company, name }: Pick<Buyer, "company" | "name">): string =>
  company === "" ? name : company;

/** Whoever pays, as invoices name them. Their taxes follow from where they are and from their number. */
export const Buyer = Schema.Struct(Struct.pick(profile, ["name", "company", "address", "taxId"]));
export type Buyer = typeof Buyer.Type;

type Told = Pick<Profile, LockableField>;

/** Whether something is known of a customer. */
export const isTold = (told: Told, field: LockableField): boolean =>
  field === "address" ? addressIn(told.address) !== null : told[field] !== null && told[field] !== "";

/** Whether nothing is missing that has to be filled in. */
export const isComplete = (told: Told, required: ReadonlyArray<ProfileField>): boolean =>
  Array.every(required, (field) => isTold(told, field));

/** The answers to the custom fields of customers that a form asks. Those that it does not ask stay as they are. */
const answers = { answers: Schema.optionalKey(Answers) };

/** What customers change of what they say about themselves, and how their invoices arrive. */
export const ProfileChange = located(Schema.Struct({ ...profile, ...answers, receiving: Receiving }));
export type ProfileChange = typeof ProfileChange.Type;

const opening = {
  ...profile,
  /** At least the country, which decides about the taxes. */
  address: Whereabouts,
  ...answers,
  currency: CurrencyCode,
};

/** What someone says who is signed in already and opens another account, which begins with their address. */
export const AccountOpening = located(Schema.Struct(opening));
export type AccountOpening = typeof AccountOpening.Type;

/** What they are about to order, which has to be something where an account comes with an order. */
const intent = { cart: Schema.optionalKey(Cart) };

/** What someone says to become a customer, once they have shown with a code that an address is theirs. */
export const Registration = located(Schema.Struct({ ...opening, ...intent, ...AcceptingTerms, key: FirstKey }));
export type Registration = typeof Registration.Type;

/** The same for whoever has come back from another service, with which they sign in from then on. */
export const RegistrationElsewhere = located(Schema.Struct({ ...opening, ...intent, ...AcceptingTerms }));
export type RegistrationElsewhere = typeof RegistrationElsewhere.Type;

/** The same with an address that they have not shown to be theirs here. */
export const Introduction = located(Schema.Struct({ ...opening, ...intent, email: Email }));
export type Introduction = typeof Introduction.Type;

/**
 * What of it goes along with a first order, whose cart is in the order. They choose no password: until they set one up,
 * they sign in with a code from a mail, or with the service from which they have come.
 */
export const FirstAccount = located(Schema.Struct({ ...opening, email: Email }));
export type FirstAccount = typeof FirstAccount.Type;

/**
 * An account that staff make. Whoever has the address owns it, and gets a link to
 * choose a password if they have none.
 */
export const NewCustomer = located(
  Schema.Struct({
    ...profile,
    ...answers,
    email: Email,
    currency: CurrencyCode,
    /** The group that they are in from the start. Without it they are in none. */
    groupId: Schema.optionalKey(Schema.NullOr(CustomerGroupId)),
    /** What they receive of their documents, if it is not what everybody does. */
    receiving: Schema.optionalKey(Receiving),
    /** Whether it may belong to somebody who signs in with this address already. Without this it is refused then. */
    isKnown: Schema.optionalKey(Schema.Boolean),
    /** Whether they have an email about it, by which whoever has no password yet chooses one. Without this they do. */
    isTold: Schema.optionalKey(Schema.Boolean),
  }),
);
export type NewCustomer = typeof NewCustomer.Type;

/** What staff write down about a customer, apart from custom fields. */
export const CustomerFacts = Schema.Struct({
  ...profile,
  currency: CurrencyCode,
  groupId: Schema.NullOr(CustomerGroupId),
  /** What is proposed first for paying, unless an order has asked for something else. */
  gateway: Schema.NullOr(GatewayName),
  /** The day of the month on which their invoices are charged. With null, each is charged when it is due. */
  chargeDay: Schema.NullOr(ChargeDay),
  /** What an hour of work costs them in their currency. With null it is what it costs their group, or everybody. */
  hourlyRate: Schema.NullOr(Price),
  /** Whether a program of the operator may have links that sign in here. */
  entryLinks: Schema.Boolean,
  receiving: Receiving,
});
export type CustomerFacts = typeof CustomerFacts.Type;

/** What staff change of that. What is left out stays as it is. */
export const CustomerEdit = located(
  Schema.Struct({
    ...Struct.map(CustomerFacts.fields, Schema.optionalKey),
    ...answers,
    /** The contact to whom invoices are written. With null they are written to the customer. */
    payerId: Schema.optionalKey(Schema.NullOr(ContactId)),
  }),
);
export type CustomerEdit = typeof CustomerEdit.Type;

/** The account as its customer sees it. */
export const AccountView = Schema.Struct({
  ...profile,
  /** The lines of the address in the order of its country, as on a letter. */
  postal: Schema.Array(Schema.String),
  /** What only staff can change, as it is known. */
  locked: Schema.Array(LockableField),
  taxIdState: Schema.NullOr(TaxIdState),
  /** Where everything about the account is sent. */
  email: Email,
  currency: CurrencyCode,
  credit: Amount,
  /** Whether a program of the operator may have links that sign in here, or nothing if there are no such links. */
  entryLinks: Schema.NullOr(Schema.Boolean),
  receiving: Receiving,
  /** The name of whoever owns the account. */
  owner: Schema.String,
  /** The name of the contact whom invoices are written to, if that is not the customer. */
  payer: Schema.NullOr(Schema.String),
  /** How many people get into the account, its owner among them. */
  members: Schema.Int,
  createdAt: Schema.DateTimeUtc,
  /** The custom fields that customers see, with what they have filled in. */
  fields: Schema.Array(FilledField),
});

/** A short number that staff and the customer can say on the telephone. Programs name a customer by the ID. */
export const CustomerNumber = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2_147_483_647 }));
/** The first one that is given here. */
export const firstCustomerNumber = 1001;

/** The account as staff see it. */
export const CustomerView = Schema.Struct({
  ...CustomerFacts.fields,
  /** The group that they are in, with what is agreed with all of it. */
  group: Schema.NullOr(Schema.Struct({ ...GroupName.fields, ...GroupTerms.fields })),
  /** What is agreed with them apart from all others. */
  terms: Terms,
  /** The terms of service that they have accepted last, when they came, or with an order or a quote. */
  acceptedTerms: Schema.NullOr(AcceptedTerms),
  /** Every custom field of customers, with what is kept of it. */
  fields: Schema.Array(FilledField),
  /** Where everything about the account is sent. */
  email: Email,
  id: CustomerId,
  number: CustomerNumber,
  /** Whether amounts in the currency are written down already, so that it cannot be changed any more. */
  isCurrencyFinal: Schema.Boolean,
  /** The lines of the address in the order of its country, as on a letter. */
  postal: Schema.Array(Schema.String),
  status: CustomerStatus,
  /** When the account is to close or has closed, if it is. */
  closing: Schema.NullOr(Closure),
  /** For whoever may see billing. */
  money: Schema.optionalKey(
    Schema.Struct({
      credit: Money,
      /** What is still to be paid for the invoices that were issued. */
      unpaid: Money,
      /** What of that should have been paid by now, and the first day on which something should have been. */
      overdue: Money,
      overdueSince: Schema.NullOr(CalendarDate),
      /** Their payments that somebody disputes, the one that has to be answered first before the others. */
      disputes: Schema.Array(OpenDispute),
    }),
  ),
  owner: Schema.Struct({
    id: UserId,
    name: Schema.String,
    email: Email,
    /** Whether they have shown that the address is theirs. */
    isVerified: Schema.Boolean,
    /** Whether they show more than the password to sign in. */
    isTwoStep: Schema.Boolean,
    ...Means.fields,
    /** When they last signed in, to whichever account. */
    lastLoginAt: Schema.NullOr(Schema.DateTimeUtc),
  }),
  /** To whom invoices are written, if that is not the customer. */
  payer: Schema.NullOr(Schema.Struct({ id: ContactId, name: Schema.String })),
  /** The kinds of mail that the customer does not want at the address of the account. */
  unwanted: Schema.Array(AccountMailKind),
  /** Nothing if nobody is asked about such a number. */
  taxIdState: Schema.NullOr(TaxIdState),
  createdAt: Schema.DateTimeUtc,
  /** When the owner or a contact last came in. */
  lastLoginAt: Schema.NullOr(Schema.DateTimeUtc),
});

/** How staff count invoices: an unpaid one is open until its day is over, and overdue after. */
export const InvoiceStanding = Schema.Literals(["paid", "open", "overdue", "draft", "cancelled", "refunded"]);
export type InvoiceStanding = typeof InvoiceStanding.Type;

/** How many records of a kind are still going, such as live services or tickets that are not done, and how many there are. */
const Going = Schema.Struct({ going: Schema.Int, all: Schema.Int });

/** The money of an account. */
const MoneyTotals = Schema.Struct({
  /** Each standing once, in its order, with how many invoices and what they were issued for. */
  invoices: Schema.Array(Schema.Struct({ standing: InvoiceStanding, count: Schema.Int, sum: Money })),
  /** Money that came in, went back and was kept by providers. A payment that was struck is in none of them. */
  received: Money,
  refunded: Money,
  fees: Money,
  net: Money,
  quotes: Going,
});

/** What an account comes to, for staff, as far as whoever asks may see it. */
export const CustomerTotals = Schema.Struct({
  /** For whoever may see billing. */
  money: Schema.optionalKey(MoneyTotals),
  /** For whoever may see services. */
  services: Schema.optionalKey(Going),
  domains: Schema.optionalKey(Going),
  /** For whoever may see tickets, and of those that they see. */
  tickets: Schema.optionalKey(Going),
  /** Whole months since the account was opened. */
  months: Schema.Int,
});
export type CustomerTotals = typeof CustomerTotals.Type;

export const AccountErasure = Schema.Struct({
  /** The name of the account as it stands there, so that a wrong ID erases nobody. */
  name: Line,
  /** Whether people who can get into no other account are erased too. */
  withUsers: Schema.Boolean,
});
export type AccountErasure = typeof AccountErasure.Type;

/** Of which products a customer has services that run, and how many. Add-ons and what is no product are left out. */
export const HeldProducts = Schema.Array(Schema.Struct({ name: TranslatedLine, count: Schema.Int }));

/** A line in the list of customers. */
export const CustomerEntry = Schema.Struct({
  id: CustomerId,
  number: CustomerNumber,
  name: Schema.String,
  company: Schema.String,
  email: Email,
  country: Schema.NullOr(CountryCode),
  group: Schema.NullOr(GroupName),
  status: CustomerStatus,
  /** For whoever may see billing. */
  debt: Schema.optionalKey(
    Schema.Struct({
      /** What is still to be paid for the invoices that were issued. */
      owed: Money,
      /** The day until which the first of it should have been paid, once that is over. */
      overdueSince: Schema.NullOr(CalendarDate),
    }),
  ),
  /** For whoever may see services. */
  holdings: Schema.optionalKey(
    Schema.Struct({
      products: HeldProducts,
      /** The next day on which one of their services or domains costs something again. */
      nextDue: Schema.NullOr(CalendarDate),
    }),
  ),
  createdAt: Schema.DateTimeUtc,
  /** When the owner or a contact last came in. */
  lastLoginAt: Schema.NullOr(Schema.DateTimeUtc),
});

/**
 * What the list of customers can be narrowed down to besides: countries where some of them are, and products of which
 * some have a service that runs, for whoever may see services.
 */
export const CustomerChoices = Schema.Struct({
  countries: Schema.Array(CountryCode),
  products: Schema.Array(Schema.Struct({ id: ProductId, name: TranslatedLine })),
});

/** The group into which staff put several customers at once, or none. */
export const Regrouping = Schema.Struct({
  groupId: Schema.NullOr(CustomerGroupId),
  /** Whether what they lose with their former group is agreed with each of them from then on. */
  keepsTerms: Schema.Boolean,
});

/** What another group would change for a customer. */
export const Regrouped = Schema.Struct({
  id: CustomerId,
  /** What they pay in a month for all services and domains that renew. */
  before: Money,
  /** The same with the discount of the other group. */
  after: Money,
  /** What holds for them only because of the group that they are in. */
  lost: Schema.Array(GroupTerm),
});

/** What the discount of a group takes off in a month of all that renews for its customers, in the currency of the operator. */
export const GroupSaving = Schema.Struct({ id: CustomerGroupId, monthly: Money });
export type GroupSaving = typeof GroupSaving.Type;

/** What staff need to know of a customer to whom they write an invoice, a quote or a ticket. */
export const CustomerCard = Schema.Struct({
  ...CustomerName.fields,
  company: Schema.String,
  email: Email,
  currency: Currency,
  language: Language,
});
export type CustomerCard = typeof CustomerCard.Type;

/** The same where it was looked for, by what stands on a bank statement as well. */
export const FoundCustomer = Schema.Struct({
  ...CustomerCard.fields,
  /** Their invoice with the number that was looked for, unless they themselves were found. */
  invoice: Schema.NullOr(InvoiceName),
});
export type FoundCustomer = typeof FoundCustomer.Type;

/** What the list of customers can be put in order by. Without a wish those come first who signed in last. */
export const CustomerOrder = ordering({
  traits: { name: "text", nextDue: "number", lastSignIn: "number", owed: "number" },
  usual: { by: "lastSignIn", isDescending: true },
});

/** What the list and the numbers above it are narrowed down to together. */
const described = {
  /**
   * Parts of a name, a company, a mail or postal address, a phone or tax number, a domain or what a service is called on its
   * server.
   */
  search: Schema.optionalKey(OptionalLine),
  groupId: Schema.optionalKey(orAllBut(CustomerGroupId)),
  country: Schema.optionalKey(orAllBut(CountryCode)),
  /** Those with a service of the product that runs. */
  productId: Schema.optionalKey(orAllBut(ProductId)),
  /** Those with a service or a domain that costs something again within so many days. */
  dueWithin: Schema.optionalKey(orAllBut(SomeDays)),
  /** Those with a domain that is not renewed by itself. */
  renewal: Schema.optionalKey(orAllBut(Schema.Literal("off"))),
  /** Those with whom this is agreed, for themselves or for their group. */
  term: Schema.optionalKey(orAllBut(Term)),
};

/** Nobody is found by what whoever asks may not see: what is owed by those who see no billing, or services and domains. */
export const CustomerFilter = Schema.Struct({
  ...described,
  /** `open` stands for all that are not closed. */
  status: Schema.optionalKey(orAllBut(Schema.Literals([...CustomerStatus.literals, "open"]))),
  /** Those who have something to pay, or only those who should have paid by now. */
  owing: Schema.optionalKey(orAllBut(Schema.Literals(["any", "overdue"]))),
  /** Those who became customers within so many days. */
  joinedWithin: Schema.optionalKey(orAllBut(SomeDays)),
  ...CustomerOrder.fields,
});
export type CustomerFilter = typeof CustomerFilter.Type;

/** Which customers a program wants, that may know the others. */
export const CustomersWanted = Schema.Struct({ ...CustomerFilter.fields, ...ofLate });
export type CustomersWanted = typeof CustomersWanted.Type;

/** Which customers a file is about: those whom staff have chosen, or all that match. */
export const CustomersInFile = Schema.Struct({
  ...Struct.omit(CustomerFilter.fields, ["before", "limit", "order"]),
  customers: Schema.optionalKey(some(CustomerId)),
});
export type CustomersInFile = typeof CustomersInFile.Type;

/** Which customers are counted. */
export const CustomerCountsFilter = Schema.Struct(described);
export type CustomerCountsFilter = typeof CustomerCountsFilter.Type;

/** For so many days staff call somebody a new customer. */
export const newFor = 30;

/** How many customers match in each part of the list, whichever of them is shown. */
export const CustomerCounts = Schema.Struct({
  all: Schema.Int,
  /** Those who should have paid something by now, for whoever may see billing. */
  overdue: Schema.optionalKey(Schema.Int),
  /** Those who became customers within the last 30 days. */
  recent: Schema.Int,
  inactive: Schema.Int,
  closed: Schema.Int,
  /** Pairs of accounts that may belong to the same customer, and of which one matches. */
  duplicates: Schema.Int,
});
export type CustomerCounts = typeof CustomerCounts.Type;

/** The customers who were there in the last quarter of an hour. */
export const OnlineCustomers = Schema.Struct({
  count: Schema.Int,
  /** The last of them, by when they were there. */
  latest: Schema.Array(Schema.Struct({ customer: CustomerName, seenAt: Schema.DateTimeUtc })),
});
export type OnlineCustomers = typeof OnlineCustomers.Type;

const details = {
  name: Line,
  company: OptionalLine,
  email: Email,
  phone: Schema.NullOr(Phone),
  address: Schema.NullOr(Address),
  taxId: OptionalCode,
  language: Language,
  /** The kinds of mail copied to the contact. */
  copies: Schema.Array(AccountMailKind),
};

/** What is on record about a contact besides what they may do, as the customer says it. */
export const ContactDetails = located(
  Schema.Struct({
    ...details,
    /** Whether invoices are written to the contact instead of the customer. For that they need an address. */
    isPayer: Schema.Boolean,
  }).check(
    Schema.makeFilter(
      ({ address, isPayer }) =>
        !isPayer || address !== null || { path: ["address"], issue: new SchemaIssue.MissingKey(undefined) },
      { expected: "an address", problem: { _tag: "Missing" } },
    ),
  ),
);
export type ContactDetails = typeof ContactDetails.Type;

/** Somebody besides the owner, who signs in with the rights that they are given, or only gets copies of mails. */
const contact = {
  ...details,
  /** Whoever is invited may say it themselves when they come. */
  name: Schema.NullOr(Line),
  /** What they may do once they have followed the invitation. Without any they get none. */
  rights: Schema.NullOr(Rights),
};

/** Nobody else is asked for the name of someone who does not come, and none is missing where invoices are written to them. */
const named = Schema.makeFilter(
  ({ address, name, rights }: Pick<ContactInput, "address" | "name" | "rights">) =>
    name !== null ||
    (rights !== null && address === null) || { path: ["name"], issue: new SchemaIssue.MissingKey(undefined) },
  { expected: "a name", problem: { _tag: "Missing" } },
);

export const ContactInput = located(Schema.Struct(contact).check(named));
export type ContactInput = Schema.Struct.Type<typeof contact>;

/** The same as a form asks for it. */
export const ContactForm = located(Schema.Struct({ ...contact, rights: Schema.NullOr(RightsForm) }).check(named));

/** What is said of somebody who is invited. The rest they say themselves. */
export const Invitation = Schema.Struct({
  email: Email,
  /** In which the invitation is written. */
  language: Language,
  rights: Rights,
});
export type Invitation = typeof Invitation.Type;

/** What is asked of whoever invites somebody. */
export const InviteForm = Schema.Struct({ email: Email, rights: RightsForm });

/** What a contact is called: by their address as long as nobody has said a name. */
export const contactName = ({ email, name }: { readonly email: string; readonly name: string | null }): string =>
  name ?? email;

export const ContactView = Schema.Struct({
  ...contact,
  id: ContactId,
  state: ContactState,
  /** Whether invoices are written to the contact instead of the customer. */
  isPayer: Schema.Boolean,
  /** Whether they show more than the password to sign in. */
  isTwoStep: Schema.Boolean,
  /** When they were added, and when they followed the invitation. */
  createdAt: Schema.DateTimeUtc,
  joinedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** When the contact last came into this account. */
  lastLoginAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type ContactView = typeof ContactView.Type;

/** Whether whoever asks may change a contact, or remove them: nobody has a say about more than they may do and read themselves. */
const isChangeable = Schema.Boolean;

/**
 * What whoever asks can give others: everything for the owner, and for a member what they may do for good. What they
 * were let do for a while is not among it.
 */
const held = Schema.Array(ContactPermission);

/** Who gets into an account, for whoever says who does. */
export const Members = Schema.Struct({
  owner: Schema.Struct({
    name: Schema.String,
    email: Email,
    isTwoStep: Schema.Boolean,
    lastLoginAt: Schema.NullOr(Schema.DateTimeUtc),
  }),
  /** Those who were let in, by their names. */
  others: Schema.Array(
    Schema.Struct({
      ...ContactView.fields,
      rights: Rights,
      isChangeable,
      /** What they may do besides that for a while. */
      grants: Schema.Array(PermissionGrant),
      /** What they ask for, as long as it waits for an answer. Only who can answer it is told, as it says why. */
      request: Schema.NullOr(
        Schema.Struct({
          ...OpenRequest.fields,
          /** Whether whoever asks can allow it: they have for good all that it asks for. */
          isAllowable: Schema.Boolean,
        }),
      ),
    }),
  ),
  held,
  /** The domains by which a website can be named that somebody gets to, those with a running service or domain first. */
  websites: Schema.Array(HostName),
});
export type Members = typeof Members.Type;

/** Who gets the mails of an account. Those about how somebody signs in go to that person alone. */
export const Recipients = Schema.Struct({
  /** Its own address. */
  account: Schema.Struct({
    name: Schema.String,
    email: Email,
    /** The kinds of mail that go there. */
    copies: Schema.Array(AccountMailKind),
    /** Those of them that cannot go only to others, as nobody else gets them or the operator leaves no choice. */
    kept: Schema.Array(AccountMailKind),
  }),
  contacts: Schema.Array(Schema.Struct({ ...ContactView.fields, isChangeable })),
  held,
});
export type Recipients = typeof Recipients.Type;

/** The contact to whom invoices are written from now on, or nobody if it is the customer again. */
export const PayerChoice = Schema.Struct({ contactId: Schema.NullOr(ContactId) });

/** Whether the mails of a kind go to somebody. */
export const MailChoice = Schema.Struct({ kind: AccountMailKind, isWanted: Schema.Boolean });
export type MailChoice = typeof MailChoice.Type;

/** The kinds that are chosen after one of them was. */
export const chosenKinds = (
  before: ReadonlyArray<AccountMailKind>,
  { isWanted, kind }: MailChoice,
): ReadonlyArray<AccountMailKind> =>
  Array.filter(AccountMailKind.literals, (each) => (each === kind ? isWanted : Array.contains(before, each)));

/**
 * The kinds of mail that go to the address of an account: those that are wanted there, and what nobody else gets, so that
 * nothing is lost. The news of the network are the only ones that nobody has to get.
 */
export const kindsOfAccount = (
  wanted: ReadonlyArray<AccountMailKind>,
  others: ReadonlyArray<{ readonly copies: ReadonlyArray<AccountMailKind> }>,
): ReadonlyArray<AccountMailKind> =>
  Array.filter(
    AccountMailKind.literals,
    (kind) =>
      Array.contains(wanted, kind) ||
      (kind !== "network" && !Array.some(others, ({ copies }) => Array.contains(copies, kind))),
  );

/** For how many days an account is offered to somebody at most. */
export const longestOffer = 30;

/** To which member the owner offers the account, with which permissions they stay themselves, and the last day to accept. */
export const HandoverOffer = Schema.Struct({ contactId: ContactId, role: NamedSet, until: CalendarDate });
export type HandoverOffer = typeof HandoverOffer.Type;

/** Whom the owner can offer the account, and what follows once somebody accepts. */
export const HandoverView = Schema.Struct({
  /** The name of whoever owns it. */
  owner: Schema.String,
  members: Schema.Array(
    Schema.Struct({
      id: ContactId,
      name: Schema.String,
      email: Email,
      isTwoStep: Schema.Boolean,
      /** Whether they sign in with this address too, so that the mails go there. With which one else is not said. */
      isReachedThere: Schema.Boolean,
    }),
  ),
  /** Whether the mails about the account go to the address of its owner, and so to that of the next one. */
  movesMails: Schema.Boolean,
  /** The payment methods that are deleted, as they are those of the owner until then. */
  payMethods: Schema.Array(Schema.String),
  /** The unpaid invoices, which stay written to whom they are. */
  unpaid: Schema.Array(Schema.Struct({ number: Schema.String, buyer: Schema.String })),
  /** What is offered now, if anything is. */
  offer: Schema.NullOr(HandoverOffer),
});
export type HandoverView = typeof HandoverView.Type;

/** A contact as staff see it, with the person who signs in, and with what. Of whoever has not come yet there is nothing. */
export const StaffContactView = Schema.Struct({
  ...ContactView.fields,
  userId: Schema.NullOr(UserId),
  ...Means.fields,
});
export type StaffContactView = typeof StaffContactView.Type;

export const GroupInput = Schema.Struct({
  name: Line,
  /** Is taken off everything that its customers order and renew. */
  discount: Share,
  /** What an hour of work costs its customers, if it is not what it costs everybody. */
  hourlyRate: Schema.NullOr(OwnAmount),
  /** What holds for all customers in the group, whatever their own account says. */
  ...GroupTerms.fields,
});
export type GroupInput = typeof GroupInput.Type;

export const GroupChange = Schema.Struct({
  ...GroupInput.fields,
  /** Whether customers who pay something else because of another discount are told by email. */
  tellsCustomers: Schema.Boolean,
});
export type GroupChange = typeof GroupChange.Type;

/** What somebody pays in a month for all that renews. */
const monthlyPrices = {
  /** Without the discount of the group. */
  list: Money,
  before: Money,
  /** With the discount that was asked about. */
  after: Money,
};

/** What the customers of a group pay in a month, and what they would with another discount. */
export const GroupPrices = Schema.Struct({
  /** The first of them by their names. */
  entries: Schema.Array(
    Schema.Struct({
      customer: CustomerName,
      /** What renews, with how many there are of each. */
      holds: Schema.Array(Schema.Struct({ name: TranslatedLine, count: Schema.Int })),
      nextInvoiceOn: Schema.NullOr(CalendarDate),
      ...monthlyPrices,
    }),
  ),
  /** What it comes to for all of them, in the currency of the operator. */
  total: Schema.Struct(monthlyPrices),
  /** How many would pay something else, and so have an email about it. */
  mails: Schema.Int,
});
export type GroupPrices = typeof GroupPrices.Type;

export const GroupView = Schema.Struct({
  ...GroupInput.fields,
  id: CustomerGroupId,
  /** How many customers are in it. */
  customers: Schema.Int,
  /** For how many domain extensions it has prices of its own. */
  extensions: Schema.Int,
  createdAt: Schema.DateTimeUtc,
});
export type GroupView = typeof GroupView.Type;

/** How the account of a customer came to be. */
export const AccountOrigin = Schema.TaggedUnion({
  /** Somebody has made it for themselves. */
  SignedUp: {
    /** Nothing for somebody who was signed in already, with another account. */
    signUp: Schema.NullOr(SignUp),
    ip: Schema.String,
    /** The country to which the network of the address was given, if that is known. */
    country: Schema.NullOr(CountryCode),
  },
  /** Staff have made it, whose name is still known. */
  Added: { by: Schema.String },
});
export type AccountOrigin = typeof AccountOrigin.Type;
