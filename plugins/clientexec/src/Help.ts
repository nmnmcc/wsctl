import { Answers } from "@nmnmcc/wsctl/plugin";
/** What the staff of a Clientexec have written for many to read. */
import { Array, DateTime, Effect, Option, String } from "effect";

import { type Ask, listed, one } from "./Asking.ts";

const { idIn, isYes, plainly, politely, text } = Answers;

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A day that is written as `Jan 5, 2026`, in English wherever it is. */
const dayNamed = (written: string): string => {
  const [, month = "", day = "", year = ""] = /^(\w{3}) (\d{1,2}), (\d{4})/.exec(written) ?? [];
  return Option.match(
    Array.findFirstIndex(months, (name) => name === month),
    {
      onNone: () => written,
      onSome: (index) => `${year}-${String.padStart(2, "0")(`${index + 1}`)}-${String.padStart(2, "0")(day)}`,
    },
  );
};

const readers: Readonly<Record<string, string>> = { 0: "customers", 2: "everyone" };

/** Where articles stand that are in no category, as each has one here. */
const top = { id: "top", within: "", name: "General", readers: "everyone" };

export const helpOf = Effect.fnUntraced(function* (ask: Ask) {
  const categories = Array.map(yield* listed(ask, "kb-categories"), (category) => ({
    id: text(category, "id"),
    within: idIn(category, "parent_id"),
    name: text(category, "name"),
    readers: isYes(category, "staff_only") ? "nobody" : "everyone",
  }));
  const known = new Set(Array.map(categories, ({ id }) => id));
  const articles = yield* Effect.forEach(
    yield* listed(ask, "kb-articles"),
    Effect.fnUntraced(function* (entry) {
      const article = yield* one(ask, `kb-articles/${text(entry, "id")}`);
      const category = text(article, "category_id");
      return {
        id: text(entry, "id"),
        category: known.has(category) ? category : top.id,
        title: text(entry, "title"),
        body: (yield* plainly(text(article, "content"))) || "-",
        readers: readers[text(article, "access")] ?? "nobody",
        publishedAt: isYes(article, "is_draft") ? "" : dayNamed(text(article, "created")),
        views: text(article, "total_visitors"),
      };
    }),
    politely,
  );
  return {
    categories: [...categories, ...(Array.some(articles, ({ category }) => category === top.id) ? [top] : [])],
    articles,
  };
});

export const announcementsOf = Effect.fnUntraced(function* (ask: Ask) {
  return yield* Effect.forEach(
    yield* listed(ask, "announcements"),
    Effect.fnUntraced(function* (entry) {
      const { content } = yield* one(ask, `announcements/${text(entry, "id")}`);
      return {
        id: text(entry, "id"),
        title: text(entry, "title"),
        body: (yield* plainly(text({ content }, "content"))) || "-",
        publishedAt: isYes(entry, "published") ? text(entry, "postdate") : "",
      };
    }),
    politely,
  );
});

/** The replies that staff have ready. */
export const repliesOf = Effect.fnUntraced(function* (ask: Ask) {
  return Answers.namedApart(
    yield* Effect.forEach(yield* listed(ask, "canned-replies"), (reply) =>
      Effect.map(plainly(text(reply, "response")), (message) => ({
        name: text(reply, "name"),
        message: message || "-",
      })),
    ),
  );
});

/** The statuses of tickets that are there from the start, and what wsctl calls them. */
const usual: Readonly<Record<string, string>> = {
  0: "open",
  1: "open",
  2: "In progress",
  3: "answered",
  [-1]: "closed",
};
const meanings: Readonly<Record<string, string>> = {
  0: "waiting",
  1: "waiting",
  2: "waiting",
  3: "resting",
  [-1]: "done",
};

/** What wsctl has no status for by itself. */
const isOwn = ({ name }: { readonly name: string }): boolean =>
  !Array.contains(["open", "answered", "closed"], String.toLowerCase(name));

/** How tickets can stand. Each status that somebody has added there behaves as one of the others. */
export const statusesOf = (statuses: ReadonlyArray<Answers.Entry>) => {
  const names = new Map(
    Array.map(statuses, (status) => [text(status, "id"), usual[text(status, "id")] ?? text(status, "name")] as const),
  );
  const own = Array.map(statuses, (status) => ({
    name: names.get(text(status, "id")) ?? "",
    meaning: meanings[text(status, "alias_to") || text(status, "id")] ?? "",
  }));
  return { names, rows: Array.filter(own, isOwn) };
};

/** A text that is written as HTML, though there are no tags in it. */
export const unescaped = (written: string): Effect.Effect<string> =>
  String.includes("&")(written) ? plainly(`<span>${written}</span>`) : Effect.succeed(written);

const priorities: Readonly<Record<string, string>> = { 1: "high", 2: "medium", 3: "low" };

/** Of when a message is, its seconds since 1970 say most, as its day is written as somebody has set it there. */
const momentOf = (seconds: string): string =>
  Option.match(seconds === "" ? Option.none() : DateTime.make(Number(seconds) * 1000), {
    onNone: () => "",
    onSome: DateTime.formatIso,
  });

const logTypes = { message: "0", attachment: "6" };

/** What is known of whoever and whatever tickets are about. */
interface Around {
  readonly customers: ReadonlySet<string>;
  readonly services: ReadonlySet<string>;
  readonly departments: ReadonlyMap<string, string>;
  readonly statuses: ReadonlyMap<string, string>;
}

/** A ticket with its messages, which are some of what its log has. */
export const ticketOf = Effect.fnUntraced(function* (ask: Ask, ticket: Answers.Entry, around: Around) {
  const id = text(ticket, "id");
  const log = yield* listed(ask, `tickets/${id}/logs`);
  const [asker, service] = [text(ticket, "user_id"), text(ticket, "package_id")];
  const customer = around.customers.has(asker) && !isYes(ticket, "is_guest") ? asker : "";
  const ofType = (type: string) => Array.filter(log, (entry) => text(entry, "log_type") === type);
  return {
    row: {
      id,
      customer,
      ...(customer === ""
        ? { guestName: yield* unescaped(text(ticket, "submitted_by")), guestEmail: text(ticket, "user_email") }
        : {}),
      number: id,
      department: around.departments.get(text(ticket, "assigned_to_department_id")) ?? "",
      subject: (yield* unescaped(text(ticket, "subject"))) || "-",
      status: around.statuses.get(text(ticket, "status_id")) ?? text(ticket, "status_name"),
      priority: priorities[text(ticket, "priority")] ?? "",
      service: around.services.has(service) ? service : "",
    },
    messages: yield* Effect.forEach(
      ofType(logTypes.message),
      Effect.fnUntraced(function* (entry) {
        const isStaff = isYes(entry, "is_admin");
        return {
          id: text(entry, "log_id"),
          ticket: id,
          author: isStaff ? "staff" : customer === "" ? "guest" : "customer",
          admin: isStaff ? yield* unescaped(text(entry, "author_name")) : "",
          writtenAt: momentOf(text(entry, "created_at_unix")),
          message: (yield* unescaped(text(entry, "message"))) || "-",
        };
      }),
    ),
    attachments: ofType(logTypes.attachment).length,
  };
});
