/** What staff have written for many to read: the replies that they put into tickets, and news. */
import { Array, Effect, Result, String } from "effect";

import type { AnnouncementId } from "#domain/Ids";
import { NewsPlace } from "#domain/Vocabulary";

import * as Announcements from "../Announcements.ts";
import { Database } from "../database/Database.ts";
import { Office } from "../Operation.ts";
import * as Support from "../Support.ts";
import * as TicketFields from "../TicketFields.ts";
import type { Before } from "./Ground.ts";
import { candidates, judging, pass, passNamed, put } from "./Passing.ts";
import { readIn, type Tables } from "./Reading.ts";

export const replies = Effect.fn("Texts.replies")(function* (files: Tables) {
  const { settings } = yield* Office;
  const { read } = yield* Database;
  const known = yield* read.query.cannedReplies.findMany({ columns: { name: true } });
  const here = new Set(Array.map(known, ({ name }) => String.toLowerCase(name)));
  const unclear = yield* Effect.filter(
    Array.map(readIn(files.replies), ({ message }) => message),
    (message) => Effect.isFailure(TicketFields.checkPlaceholders(message, "message")),
  );
  const passed = passNamed(
    "replies",
    files.replies,
    ({ name }) => here.has(String.toLowerCase(name)),
    ({ category = "", message, name }, { line }) =>
      Array.contains(unclear, message)
        ? Result.fail([judging("replies", line).problem("message", { _tag: "Rule", rule: "placeholder_unknown" })])
        : Result.succeed({ value: { category, name, message: { [settings.language]: message } }, remarks: [] }),
  );
  yield* Effect.forEach(passed.coming, (reply) => Support.addCannedReply(reply), { discard: true });
  return passed.entries;
});

export const announcements = Effect.fn("Texts.announcements")(function* (files: Tables, before: Before) {
  const { settings } = yield* Office;
  const given = yield* candidates({ before, same: new Map() }, "announcements", files.announcements, () => "");
  return yield* put(
    pass("announcements", given, ({ body, publishedAt = null, title }) =>
      Result.succeed({
        value: {
          title: { [settings.language]: title },
          body: { [settings.language]: body },
          publishedAt,
          readers: "everyone" as const,
          places: NewsPlace.literals,
          subject: null,
        },
        remarks: [],
      }),
    ),
    (coming) =>
      Effect.map(
        Effect.forEach(coming, ({ id, value }) =>
          Effect.map(Announcements.add(value), (recordId) => [id, recordId] as const),
        ),
        (written): ReadonlyMap<string, AnnouncementId> => new Map(written),
      ),
  );
});
