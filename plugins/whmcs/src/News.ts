import { Answers } from "@nmnmcc/wsctl/plugin";
/** What the staff of a WHMCS have written for many to read. */
import { Array, Effect, Record, Result, String } from "effect";

import { type Ask, listed, listIn } from "./Asking.ts";

const { idIn, isYes, plainly, text } = Answers;

/** What stands there for what differs from ticket to ticket, and here. */
const placeholders: Readonly<Record<string, string>> = { "[NAME]": "{{name}}" };

const filledIn = (written: string): string =>
  Array.reduce(Record.toEntries(placeholders), written, (said, [there, here]) => String.replaceAll(there, here)(said));

/** The canned replies. They have no ID, and only the question tells in which category one is. */
export const repliesOf = Effect.fnUntraced(function* (ask: Ask) {
  const categories = listIn(yield* ask("GetTicketPredefinedCats"), "categories");
  const found = yield* Effect.forEach(
    categories,
    Effect.fnUntraced(function* (category) {
      const replies = listIn(
        yield* ask("GetTicketPredefinedReplies", { catid: text(category, "id") }),
        "predefinedreplies",
      );
      return yield* Effect.forEach(replies, (reply) =>
        Effect.map(plainly(text(reply, "reply")), (message) => ({
          name: text(reply, "name"),
          category: text(category, "name"),
          message: String.trim(filledIn(message)),
        })),
      );
    }),
  );
  // Here each has a name of its own.
  const alike = Record.values(Array.groupBy(Array.flatten(found), ({ name }) => String.toLowerCase(name)));
  return Array.flatMap(alike, ([first, ...others]) => [
    first,
    ...Array.map(others, (reply, index) => ({ ...reply, name: `${reply.name} (${index + 2})` })),
  ]);
});

/** The news in the language of the installation, as translations are entries of their own that name the original. */
export const announcementsOf = Effect.fnUntraced(function* (ask: Ask) {
  const all = yield* listed(ask, "GetAnnouncements", "announcements");
  const [originals, translations] = Array.partition(all, (one) =>
    idIn(one, "parentid") === "" ? Result.succeed(one) : Result.fail(one),
  );
  const rows = yield* Effect.forEach(originals, (one) =>
    Effect.map(plainly(text(one, "announcement")), (body) => ({
      id: text(one, "id"),
      title: text(one, "title"),
      body,
      publishedAt: isYes(one, "published") ? text(one, "date") : "",
    })),
  );
  return { rows, translations: translations.length };
});
