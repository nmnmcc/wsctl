import { type Count, pluralOf } from "../../../Plural.ts";

const plural = pluralOf("en");

/** What waits for the staff, and how the business goes. */
export const overview = {
  quiet: "Nothing waiting",
  queue: {
    kind: "Type",
    subject: "Item",
    since: "Waiting since",
    search: "Number, customer or domain",
    /** Until when it has to be done. What is late already belongs to each. */
    today: "By today",
    week: "Within 7 days",
    everyone: "Everyone",
    customers: (count: Count) => plural(count, { one: `${count.text} customer`, other: `${count.text} customers` }),
    byCustomer: "Overdue invoices by customer",
    byOrder: "Check orders one by one",
    permissions: "Permission requests",
    assign: "Assign",
    plan: "Change due date",
    planHint: "Empty: each keeps its due date",
    changed: (count: Count) =>
      plural(count, { one: `${count.text} item changed`, other: `${count.text} items changed` }),
    finish: "Mark as done",
    finished: "Done",
    /** How somebody goes through what waits, and the way back to all of it where there is only room for one entry. */
    look: { label: "View", list: "List", beside: "List with preview" },
    open: "Open",
    back: "All waiting",
    /** Said of an entry that somebody else is done with. */
    gone: "No longer waiting",
    action: "Action",
    time: "Time",
  },
  /** The server cannot be reached, and what staff do meanwhile is kept until it can. */
  offline: {
    lost: (time: string) => `Connection lost, data as of ${time}`,
    away: "Connection lost",
    unsent: "Unsent",
    count: (n: Count) => plural(n, { one: `${n.text} item not sent`, other: `${n.text} items not sent` }),
    kept: "Kept on this device, sent once the connection is back",
    text: "Text",
    late: "May have arrived already",
    insist: "Send anyway",
    dropped: "Deleted from this device; cannot be undone",
    todos: (n: Count) => plural(n, { one: `${n.text} to-do`, other: `${n.text} to-dos` }),
    step: (what: string, name: string) => `${what}: ${name}`,
  },
  notices: {
    title: "Notifications",
    none: "No notifications",
    given: "Assigned",
    mentions: "Mentions",
    watched: "Watched",
    system: "System",
    unread: "Unread",
    /** A ticket or an invoice, by its number. */
    numbered: (kind: string, number: string) => `${kind} ${number}`,
    latestNumber: "Last number",
    /** What somebody wrote or did. */
    said: (who: string, what: string) => `${who}: ${what}`,
    dailyWork: (day: string) => `Daily work, ${day}`,
    /** Of a network issue that they look after. */
    updateDue: (at: string) => `The next update was promised by ${at}`,
    settings: "Notification settings",
    watch: "Watch",
    unwatch: "Stop watching",
  },
  /** Who was there in the last quarter of an hour. */
  online: {
    staff: "Staff online",
    customers: "Customers online",
    nobody: "No customers in the last 15 minutes",
    seen: "Last seen",
  },
  newRelease: {
    title: (version: string) => `wsctl ${version} available`,
    about: (running: string, day: string) => `Released on ${day}; running: ${running}`,
    whatIsNew: "Release notes",
  },
};
