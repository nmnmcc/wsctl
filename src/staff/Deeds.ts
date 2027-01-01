/** What an entry of the log about something that staff did was done with: of which kind that is, its name and its page. */
import { Array, Option, Predicate, Schema, String } from "effect";

import type { Wording } from "#components/Words";
import type { Activity } from "#domain/Activity";
import { EventName } from "#domain/Hooks";
import { StaffNoteId } from "#domain/Ids";
import { LoggedValue } from "#domain/Logged";
import type { ActivityEntry } from "#domain/Logs";
import { type Matter, type Related, relatedIn } from "#domain/Matter";
import { activityText } from "#localization/ActivityText";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { nounOfHit } from "./Hits.ts";
import { pageOf } from "./Links.ts";
import { StaffRoute } from "./routes.ts";

interface Thing {
  readonly kind: string;
  readonly name: string;
  readonly page: { readonly tag: StaffRoute["_tag"]; readonly href: string } | null;
}

/** By which field an entry has the name of each kind of record. */
const fields: Readonly<Record<Related["_tag"], string>> = {
  Customer: "customer",
  Service: "service",
  Domain: "domain",
  Invoice: "invoice",
  Order: "order",
  Quote: "quote",
  Ticket: "ticket",
  Project: "project",
  Payment: "reference",
  Billable: "billable",
  Expense: "expense",
  Server: "name",
};

const pageOfMatter = (about: Matter | null) => (about === null ? null : pageOf(about));

const nameIn = (said: Readonly<Record<string, unknown>>, field: string) => {
  const name = said[field];
  return Predicate.isString(name) ? name : "";
};

/** What was done to a customer as such is about them. Of what is about nothing, nothing is said. */
export const thingOf = (
  texts: StaffTexts,
  { messages }: Wording,
  { activity, customer }: Pick<ActivityEntry, "activity" | "customer">,
): Thing | null => {
  const { queueKind } = messages.vocabulary;
  const nouns = nounOfHit(texts);
  if ("todoId" in activity) {
    return {
      kind: queueKind.Todo,
      name: activity.todo,
      page: { tag: "Todo", href: StaffRoute.Todo.href({ params: { id: activity.todoId } }) },
    };
  }
  if (activity._tag === "WorkAssigned" || activity._tag === "WorkScheduled") {
    return { kind: queueKind[activity.kind], name: activity.subject, page: pageOfMatter(activity.about) };
  }
  if ("record" in activity) {
    return {
      kind: String.capitalize(messages.records[activity.record]),
      name: "name" in activity ? activity.name : "",
      page:
        activity._tag === "RecordSaved" && activity.record === "staffNote" && activity.recordId !== undefined
          ? { tag: "Note", href: StaffRoute.Note.href({ params: { id: StaffNoteId.make(activity.recordId) } }) }
          : null,
    };
  }
  return Option.match(Array.head(relatedIn(activity)), {
    onSome: (about) => ({ kind: nouns[about._tag], name: nameIn(activity, fields[about._tag]), page: pageOf(about) }),
    onNone: () =>
      customer === null
        ? null
        : { kind: nouns.Customer, name: customer.name, page: pageOf({ _tag: "Customer", id: customer.id }) },
  });
};

const isEvent = Schema.is(EventName);
const isColleague = LoggedValue.guards.Colleague;

/** What was done, in a few words, and to whom something was given by it. */
export const deedOf = (texts: StaffTexts, words: Wording, activity: Activity) => {
  const { name } = texts.hooks;
  const givenTo = (to: LoggedValue | null) => (to !== null && isColleague(to) ? to.name : texts.planning.todos.nobody);
  if (activity._tag === "WorkAssigned" || activity._tag === "TodoHanded" || activity._tag === "TodoStepHanded") {
    return { name: name[activity._tag], to: givenTo(activity.to) };
  }
  if (activity._tag === "TicketEdited") {
    const [change, ...others] = activity.changes;
    if (change?.field === "assignee" && Array.isReadonlyArrayEmpty(others)) {
      return { name: name.WorkAssigned, to: givenTo(change.to) };
    }
  }
  return { name: isEvent(activity._tag) ? name[activity._tag] : activityText(words, activity), to: null };
};
