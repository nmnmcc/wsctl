/** What the logs have as a file, which nobody can read more in than on their page. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, flow, Stream, String } from "effect";

import type { AdminId } from "#domain/Ids";
import type { TimelineSelection } from "#domain/Logs";
import { Email } from "#domain/Text";
import { Database } from "#server/database/Database";
import { logFile } from "#server/http/LogFile";
import { auditAccount, inquiry, known } from "#server/Operation";
import * as Timeline from "#server/Timeline";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";
import { logMail } from "../support/zenobia.ts";

const made = (filter: TimelineSelection) => inquiry(logFile(filter, { language: "en", timeZone: "Asia/Tokyo" }));

const textOf = ({ content }: Effect.Success<ReturnType<typeof made>>) => Stream.mkString(Stream.decodeText(content));

/** The lines below the names of the columns. */
const linesOf = flow(textOf, Effect.map(flow(String.split("\r\n"), Array.drop(1), Array.filter(String.isNonEmpty))));

/** How many mails somebody finds on the page and in the file, which is only read when nobody knows any more who asked. */
const mailsFor = Effect.fnUntraced(function* (admin: AdminId) {
  const kind = { kind: "Mail" } as const;
  const { entries } = yield* inquiry(Timeline.list(kind)).pipe(Desk.asAdmin(admin));
  const file = yield* made(kind).pipe(Desk.asAdmin(admin));
  return { page: entries.length, file: (yield* linesOf(file)).length };
});

/** What stands above the first column for a reader. */
const titleFor = (timeZone: string | null) =>
  Effect.map(
    Effect.flatMap(inquiry(logFile({}, { language: "en", timeZone })), textOf),
    flow(String.split(","), Array.headNonEmpty),
  );

layer(World.layer, { buildPerTest: true })("The file of the logs", (test) => {
  test.effect("has every entry once and the latest first, in however many parts the page shows them", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer("Ada Lovelace");
      const numbers = Array.range(1, 120);
      yield* World.onAccount(
        id,
        Effect.forEach(numbers, (n) =>
          auditAccount({ _tag: "InvoicesGathered", invoices: [`RE-${n}`], amount: World.dollars(2) }),
        ),
      );
      const lines = yield* linesOf(yield* made({ about: id, search: "RE" }));
      const told = Array.map(lines, (line) => /RE-(\d+)/u.exec(line)?.[1]);
      assert.deepStrictEqual(told, Array.reverse(Array.map(numbers, (n) => `${n}`)));
      // The time is that of the reader, whom a spreadsheet understands.
      assert.match(lines[0] ?? "", /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},/u);
      assert.include(lines[0], "Ada Lovelace");
    }),
  );

  test.effect("says in which zone its times are", () =>
    Effect.gen(function* () {
      assert.include(yield* titleFor("Asia/Tokyo"), "When (Asia/Tokyo)");
      yield* World.setRules({ timeZone: "Europe/Berlin" });
      assert.include(yield* titleFor(null), "When (Europe/Berlin)");
    }),
  );

  test.effect("has nothing about tickets for whoever reads the logs and no tickets", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      yield* Desk.open(id, yield* Desk.addDepartment("Help"));
      const { read } = yield* Database;
      const { id: replyId } = yield* known(read.query.ticketReplies.findFirst());
      const address = Email.make("ada@example.org");
      yield* logMail(id, address, { _tag: "TicketReplied", replyId });
      yield* logMail(id, address, { _tag: "PayoutDeclined", amount: World.dollars(2), reason: "" });

      const all = yield* mailsFor(yield* Desk.addAdmin("Grete"));
      const fewer = yield* mailsFor(yield* Desk.addClerk("Clara", ["logs", "customers", "billing"]));
      assert.strictEqual(all.file, all.page);
      assert.deepStrictEqual(fewer, { page: all.page - 1, file: all.page - 1 });
    }),
  );
});
