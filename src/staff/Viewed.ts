/** Where a saved view is found: the address of its list, narrowed down as the view has it. */
import { Array, Predicate, Struct } from "effect";

import type { BillableFilter } from "#domain/Billables";
import type { SavedViewId } from "#domain/Ids";
import type { StaffOrderFilter } from "#domain/Orders";
import type { ProjectFilter } from "#domain/Projects";
import { ViewConditions } from "#domain/SavedViews";
import type { TicketFilter } from "#domain/Support";
import type { TodoFilter } from "#domain/Todos";
import type { TransitionFilter } from "#domain/Transitions";
import type { WhoseWork } from "#domain/WhoseWork";

import { whoseOf } from "./pages/overview/Narrowing.ts";
import { ofNewTodo, StaffRoute } from "./routes.ts";

/** Whose work an address asks for. Without a word of it, it is what the one who looks has, and what nobody has. */
const whoseIn = (assignee: WhoseWork | undefined) =>
  assignee === undefined ? { assignee: "all" as const } : assignee === "mine" ? {} : { assignee };

/** What else the address of a list can have. */
interface Beyond {
  /** The form in front of it that keeps it under a name. */
  readonly saving?: "new" | SavedViewId;
  /** How the tickets are shown. */
  readonly as?: "table" | undefined;
}

/** The address of a list that is asked this. */
export const addressOf = (conditions: ViewConditions, { as, ...form }: Beyond = {}): string =>
  ViewConditions.match(conditions, {
    Queue: ({ filter: { assignee, ...filter } }) =>
      StaffRoute.Queue.href({ search: { ...filter, ...whoseIn(assignee), ...form } }),
    Todos: ({ filter: { assignee, ...filter } }) =>
      StaffRoute.Todos.href({ search: { ...filter, ...whoseIn(assignee), ...form } }),
    Customers: ({ filter }) => StaffRoute.Customers.href({ search: { ...filter, ...form } }),
    Users: ({ filter }) => StaffRoute.Users.href({ search: { ...filter, ...form } }),
    Orders: ({ filter }) => StaffRoute.Orders.href({ search: { status: "any", ...filter, ...form } }),
    Services: ({ filter }) => StaffRoute.Services.href({ search: { ...filter, ...form } }),
    Domains: ({ filter }) => StaffRoute.Domains.href({ search: { ...filter, ...form } }),
    Changes: ({ filter }) => StaffRoute.Changes.href({ search: { ...filter, ...form } }),
    PriceChanges: ({ filter }) => StaffRoute.PriceChanges.href({ search: { ...filter, ...form } }),
    Invoices: ({ filter }) => StaffRoute.Invoices.href({ search: { ...filter, ...form } }),
    Billables: ({ filter }) => StaffRoute.Billables.href({ search: { state: "any", ...filter, ...form } }),
    Corrections: ({ filter }) => StaffRoute.Corrections.href({ search: { ...filter, ...form } }),
    Transactions: ({ filter }) => StaffRoute.Transactions.href({ search: { ...filter, ...form } }),
    Disputes: ({ filter }) => StaffRoute.Disputes.href({ search: { ...filter, ...form } }),
    Quotes: ({ filter }) => StaffRoute.Quotes.href({ search: { ...filter, ...form } }),
    Mailings: ({ filter }) => StaffRoute.Mailings.href({ search: { ...filter, ...form } }),
    Products: ({ filter }) => StaffRoute.Products.href({ search: { ...filter, ...form } }),
    Promotions: ({ filter }) => StaffRoute.Promotions.href({ search: { ...filter, ...form } }),
    Articles: ({ filter }) => StaffRoute.Articles.href({ search: { ...filter, ...form } }),
    Announcements: ({ filter }) => StaffRoute.Announcements.href({ search: { ...filter, ...form } }),
    NetworkIssues: ({ filter }) => StaffRoute.NetworkIssues.href({ search: { ...filter, ...form } }),
    Projects: ({ filter }) => StaffRoute.Projects.href({ search: { state: "any", ...filter, ...form } }),
    Tasks: ({ filter }) => StaffRoute.Tasks.href({ search: { ...filter, ...form } }),
    Tickets: ({ filter }) =>
      StaffRoute.Tickets.href({ search: { status: "any", ...filter, ...form, ...(as === undefined ? {} : { as }) } }),
  });

type Shown<Page extends StaffRoute["_tag"]> = Extract<StaffRoute, { readonly _tag: Page }>["search"];

/** What the list of to-dos is asked, whatever stands in front of it. */
export const todosAsked = ({ assignee, ...shown }: Shown<"Todos">): Omit<TodoFilter, "about"> => ({
  ...Struct.omit(shown, ["saving", ...Struct.keys(ofNewTodo)]),
  ...whoseOf(assignee),
});

/** What the list of tickets is asked: what waits for staff. Whoever looks for something, or for the tickets of a customer, wants all. */
export const ticketsAsked = ({ status, ...shown }: Shown<"Tickets">): TicketFilter => {
  const search = Struct.omit(shown, ["as", "form", "open", "saving"]);
  if (status === "any") return search;
  if (status !== undefined) return { ...search, status };
  const isSought = search.search !== undefined || search.customerId !== undefined || search.conditions !== undefined;
  return isSought ? search : { ...search, status: "waiting" };
};

/** Of those that wait, whoever has waited longest comes first. */
const longest = { order: { by: "placed", isDescending: false } } as const;

/** What the list of orders is asked: those that wait for staff. Whoever looks for something, or for the orders of a customer, wants all. */
export const ordersAsked = ({ status, ...shown }: Shown<"Orders">): StaffOrderFilter => {
  const search = Struct.omit(shown, ["form", "open", "saving"]);
  if (status === "any") return search;
  if (status === "pending") return { ...longest, ...search, status };
  if (status !== undefined) return { ...search, status };
  const { customerId, network, promotionId, search: text } = search;
  const isSought = Array.some([customerId, network, promotionId, text], Predicate.isNotUndefined);
  return isSought ? search : { ...longest, ...search, status: "pending" };
};

/** What is due first matters most as long as the work goes on. */
const soonest = { order: { by: "dueOn", isDescending: false } } as const;

/** What the list of projects is asked. Whoever looks for something, or for the projects of a customer, also wants those that are over. */
export const projectsAsked = ({ state, ...shown }: Shown<"Projects">): ProjectFilter => {
  const search = Struct.omit(shown, ["saving"]);
  if (state === "any") return search;
  if (state === "finished") return { ...search, state };
  if (state !== undefined) return { ...soonest, ...search, state };
  const { billing, customerId, invoiceId, search: text, ticketId } = search;
  const isSought = Array.some([billing, customerId, invoiceId, text, ticketId], Predicate.isNotUndefined);
  return isSought ? search : { ...soonest, ...search, state: "unfinished" };
};

/** What the list of billable items is asked. Whoever looks for something, or for those of a customer, also wants what is over. */
export const billablesAsked = ({ state, ...shown }: Shown<"Billables">): BillableFilter => {
  const search = Struct.omit(shown, ["edit", "form", "saving"]);
  if (state === "any") return search;
  if (state !== undefined) return { ...search, state };
  const { customerId, projectId, search: text, ticketId } = search;
  return Array.some([customerId, projectId, text, ticketId], Predicate.isNotUndefined)
    ? search
    : { ...search, state: "open" };
};

/** What the list of changes and cancellations is asked. Without anything it has what is still to come. */
export const changesAsked = (shown: Shown<"Changes">): TransitionFilter => {
  const asked = Struct.omit(shown, ["form", "open", "saving"]);
  return Array.isReadonlyArrayEmpty(Struct.keys(Struct.omit(asked, ["before"]))) ? { ...asked, state: "open" } : asked;
};
