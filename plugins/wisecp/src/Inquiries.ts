import { Answers, Failure } from "@nmnmcc/wsctl/plugin";
/** What people have asked at a WISECP, with what was answered, noted and sent along. */
import { Array, Effect, Result, String } from "effect";
import { Base64 } from "effect/encoding";

import { all, type Ask, entryIn, messagesIn, one } from "./Asking.ts";

const { idIn, isYes, partsOf, plainly, text, yes } = Answers;

/** What the statuses are called here that are there from the start. `waiting` waits for the staff. */
const usual: Readonly<Record<string, string>> = {
  open: "open",
  waiting: "open",
  process: "In progress",
  replied: "answered",
  solved: "closed",
};
const meanings: Readonly<Record<string, string>> = {
  open: "waiting",
  waiting: "waiting",
  process: "waiting",
  replied: "resting",
  solved: "done",
};

/** How tickets can stand. A status that somebody has added stands on one of the others. */
export const statusesOf = (statuses: ReadonlyArray<Answers.Entry>) => {
  const own = Array.filter(statuses, (status) => idIn(status, "id") !== "");
  return {
    names: new Map(Array.map(own, (status) => [text(status, "id"), text(status, "name")] as const)),
    rows: [
      { name: "In progress", meaning: "waiting" },
      ...Array.filterMap(own, (status) => {
        const name = text(status, "name");
        return Array.contains(["in progress", "open", "answered", "closed"], String.toLowerCase(name))
          ? Result.failVoid
          : Result.succeed({ name, meaning: meanings[text(status, "base")] ?? "" });
      }),
    ],
  };
};

/** The end of the name of a file that says of what type it is. */
const typeOf = (name: string): string => /\.[A-Za-z0-9]{1,10}$/.exec(name)?.[0] ?? "";

/** A file, with how it is asked for. A reply calls it by its `file_name`, and a note by its `name`. */
const attachedTo = (ask: Ask, path: string, reply: string, file: Answers.Entry, name: string) => {
  const at = `${path}/attachments/${text(file, "id")}`;
  return {
    row: { id: `${reply}-${text(file, "id")}`, reply, name },
    content: Effect.flatMap(one(ask, at), (answer) =>
      Result.match(Base64.decode(text(answer, "content_base64")), {
        onSuccess: Effect.succeed,
        onFailure: () => Failure.refused(`${at}: It is a file that cannot be read.`),
      }),
    ),
  };
};

/** What is known of whoever and whatever tickets are about. */
interface Around {
  readonly customers: ReadonlySet<string>;
  readonly services: ReadonlySet<string>;
  readonly statuses: ReadonlyMap<string, string>;
}

/** A ticket with its messages and notes. What the other side keeps as a secret of a ticket is not asked for. */
export const ticketOf = Effect.fnUntraced(function* (ask: Ask, id: string, around: Around) {
  const ticket = yield* one(ask, `tickets/${id}`);
  const replies = yield* messagesIn(ask, id);
  const notes = yield* all(ask, `tickets/${id}/notes`);
  const [asker, service] = [text(entryIn(ticket, "client"), "id"), text(entryIn(ticket, "service"), "id")];
  const customer = around.customers.has(asker) ? asker : "";
  const [sender, client] = [entryIn(ticket, "sender"), entryIn(ticket, "client")];
  const status = text(ticket, "status");
  const files = [
    ...Array.flatMap(replies, (reply) =>
      Array.map(partsOf(reply, "attachments"), (file) =>
        attachedTo(ask, `tickets/${id}`, text(reply, "id"), file, text(file, "file_name")),
      ),
    ),
    ...Array.flatMap(notes, (note) =>
      Array.map(partsOf(note, "attachments"), (file) =>
        attachedTo(
          ask,
          `tickets/${id}/notes/${text(note, "id")}`,
          `note-${text(note, "id")}`,
          file,
          text(file, "name"),
        ),
      ),
    ),
  ];
  return {
    row: {
      id,
      customer,
      ...(customer === ""
        ? {
            guestName: text(sender, "name") || text(client, "name"),
            guestEmail: text(sender, "email") || text(client, "email"),
          }
        : {}),
      number: id,
      department: text(entryIn(ticket, "department"), "name"),
      subject: text(ticket, "subject") || "-",
      status: around.statuses.get(text(ticket, "custom_status_id")) ?? usual[status] ?? status,
      service: around.services.has(service) ? service : "",
      language: Answers.languageTagged(text(ticket, "lang")),
    },
    fields: Array.filter(partsOf(ticket, "custom_fields"), (field) => text(field, "value") !== "").length,
    messages: [
      ...(yield* Effect.forEach(replies, (reply) =>
        Effect.map(plainly(text(reply, "message")), (message) => ({
          id: text(reply, "id"),
          ticket: id,
          author: isYes(reply, "is_admin") ? "staff" : customer === "" ? "guest" : "customer",
          admin: isYes(reply, "is_admin") ? text(reply, "author_name") : "",
          writtenAt: text(reply, "created_at"),
          message: message || "-",
          internal: yes(isYes(reply, "hidden")),
        })),
      )),
      ...(yield* Effect.forEach(notes, (note) =>
        Effect.map(plainly(text(note, "message")), (message) => ({
          id: `note-${text(note, "id")}`,
          ticket: id,
          author: "staff",
          admin: "",
          writtenAt: text(note, "created_at"),
          message: message || "-",
          internal: "yes",
        })),
      )),
    ],
    // Neither what a file was called there nor its ID becomes a path, as both can be anything.
    files: Array.map(files, ({ content, row }, position) => ({
      content,
      row: { ...row, file: `${id}-${position + 1}${typeOf(row.name)}` },
    })),
  };
});
