/** Lists that staff have narrowed down and keep under a name, for themselves or for others. */
import { Schema, Struct } from "effect";

import { CustomerFilter } from "./Accounts.ts";
import { BillableFilter } from "./Billables.ts";
import { MailingsFilter } from "./Campaigns.ts";
import { ArticleFilter, StaffAnnouncementFilter } from "./Content.ts";
import { StaffCorrectionFilter } from "./Corrections.ts";
import { DisputeSelection } from "./Disputes.ts";
import { StaffDomainFilter } from "./Domains.ts";
import { SavedViewId } from "./Ids.ts";
import { StaffInvoiceFilter } from "./Invoices.ts";
import { NetworkIssueFilter } from "./IssueRecords.ts";
import { StaffOrderFilter } from "./Orders.ts";
import { TransactionSumsFilter } from "./Payments.ts";
import type { Permission } from "./Permission.ts";
import { PriceChangeSelection } from "./PriceChanges.ts";
import { ProductFilter } from "./Products.ts";
import { ProjectFilter, ProjectTaskFilter } from "./Projects.ts";
import { PromotionFilter } from "./Promotions.ts";
import { StaffQuoteFilter } from "./Quotes.ts";
import { Reader } from "./Reader.ts";
import { StaffServiceFilter } from "./Services.ts";
import { TicketFilter } from "./Support.ts";
import { Line } from "./Text.ts";
import { ListConditions } from "./TicketConditions.ts";
import { TodoFilter } from "./Todos.ts";
import { TransitionFilter } from "./Transitions.ts";
import { UserSelection } from "./Users.ts";
import { ListedKind, QueueFilter } from "./Workbench.ts";

/** The filter of a list, but for the place where a part of it begins. A search for nothing is no condition. */
const asking = <Fields extends Schema.Struct.Fields>(fields: Fields) => ({
  ...Struct.omit(fields, ["before", "limit", "search"]),
  search: Schema.optionalKey(Line),
});

/** What each list is asked. */
export const ViewConditions = Schema.TaggedUnion({
  /** What waits for staff, without the to-dos alone, as they have a page of their own. */
  Queue: {
    filter: Schema.Struct({ ...asking(QueueFilter.fields), kind: Schema.optionalKey(ListedKind) }),
  },
  /** What the staff have written down to do, whether it is done or not. */
  Todos: { filter: Schema.Struct(Struct.omit(asking(TodoFilter.fields), ["about"])) },
  Customers: { filter: Schema.Struct(asking(CustomerFilter.fields)) },
  /** The people who sign in on the side of customers. */
  Users: { filter: Schema.Struct(asking(UserSelection.fields)) },
  Orders: { filter: Schema.Struct(asking(StaffOrderFilter.fields)) },
  Services: { filter: Schema.Struct(asking(StaffServiceFilter.fields)) },
  Domains: { filter: Schema.Struct(asking(StaffDomainFilter.fields)) },
  Changes: { filter: Schema.Struct(asking(TransitionFilter.fields)) },
  /** New prices for many services or domains at once. */
  PriceChanges: { filter: PriceChangeSelection },
  Invoices: { filter: Schema.Struct(asking(StaffInvoiceFilter.fields)) },
  Billables: { filter: Schema.Struct(asking(BillableFilter.fields)) },
  Corrections: { filter: Schema.Struct(asking(StaffCorrectionFilter.fields)) },
  /** Money that came in or went out. */
  Transactions: { filter: Schema.Struct(asking(TransactionSumsFilter.fields)) },
  /** Payments that customers dispute at their bank. */
  Disputes: { filter: Schema.Struct(asking(DisputeSelection.fields)) },
  Quotes: { filter: Schema.Struct(asking(StaffQuoteFilter.fields)) },
  Projects: { filter: Schema.Struct(asking(ProjectFilter.fields)) },
  /** The mails to many. */
  Mailings: { filter: Schema.Struct(asking(MailingsFilter.fields)) },
  Products: { filter: Schema.Struct(asking(ProductFilter.fields)) },
  Promotions: { filter: Schema.Struct(asking(PromotionFilter.fields)) },
  /** What staff have written for the help. */
  Articles: { filter: Schema.Struct(asking(ArticleFilter.fields)) },
  /** What staff have written for the news. */
  Announcements: { filter: Schema.Struct(asking(StaffAnnouncementFilter.fields)) },
  /** Outages and planned work. */
  NetworkIssues: { filter: Schema.Struct(asking(NetworkIssueFilter.fields)) },
  /** What is still to be done on projects. */
  Tasks: { filter: Schema.Struct(asking(ProjectTaskFilter.fields)) },
  Tickets: {
    filter: Schema.Struct({
      ...Struct.omit(asking(TicketFilter.fields), ["conditions"]),
      conditions: Schema.optionalKey(ListConditions),
    }),
  },
});
export type ViewConditions = typeof ViewConditions.Type;

export const ViewedList = Schema.Literals(Struct.keys(ViewConditions.cases));
export type ViewedList = typeof ViewedList.Type;

/** What somebody must be allowed to see to have views of a list. Everybody has a queue. */
export const needsOfView: Readonly<Record<ViewedList, Permission | "any">> = {
  Queue: "any",
  Todos: "any",
  Customers: "customers",
  Users: "customers",
  Orders: "orders",
  Services: "services",
  Domains: "services",
  Changes: "services",
  PriceChanges: "services",
  Invoices: "billing",
  Billables: "billing",
  Corrections: "billing",
  Transactions: "billing",
  Disputes: "billing.disputes",
  Quotes: "billing",
  Tickets: "support",
  Mailings: "customers",
  Products: "catalog",
  Promotions: "catalog",
  Articles: "content",
  Announcements: "content",
  NetworkIssues: "content",
  Projects: "projects",
  Tasks: "projects",
};

export const SavedViewInput = Schema.Struct({
  name: Line,
  conditions: ViewConditions,
  /** Only whoever may change settings makes a view for others, and changes it. */
  reader: Reader,
  /** Whether the one who saves it gets a mail about what comes into it, once an hour. */
  isWatched: Schema.Boolean,
});
export type SavedViewInput = typeof SavedViewInput.Type;

/** So many entries of a view are counted at most, and looked through for new ones, those made last first. */
export const mostInView = 1000;

/** How many entries there are, up to one more than are counted. */
const count = Schema.Int;

export const SavedViewEntry = Schema.Struct({
  ...SavedViewInput.fields,
  id: SavedViewId,
  /** How many entries the one who asks sees there. `1001` stands for more than 1,000. */
  count,
  /** Whether the one who asks may change it. */
  mayChange: Schema.Boolean,
});
export type SavedViewEntry = typeof SavedViewEntry.Type;

/** What a view would have in it if it was saved. */
export const ViewMatches = Schema.Struct({ count });
