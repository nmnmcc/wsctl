/** What happens to the tables of an installation that holds something. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, Layer, Path, Record, Schema, String, Struct } from "effect";
import { SqlClient } from "effect/sql";

import { Activity } from "#domain/Activity";
import { type MailingKind, Message } from "#domain/Message";
import * as Postgres from "#server/database/Postgres";

import * as TestDatabase from "../support/database.ts";

const migration = (...statements: ReadonlyArray<string>) => Array.join(statements, ";--> statement-breakpoint\n");

/** Two migrations of a table with a rule that waits for the end of its transaction, as those of the books do. */
const books = {
  "20260101000000_books": migration(
    "create table books (id int primary key, total int not null)",
    "create function checked() returns trigger language plpgsql as 'begin return null; end'",
    "create constraint trigger consistent after insert or update on books deferrable initially deferred for each row execute function checked()",
    "insert into books values (1, 0)",
  ),
  "20260102000000_notes": migration("update books set total = 1", "alter table books add column note text"),
};

/** A folder with the migrations of wsctl that come before one of them. */
const before = Effect.fnUntraced(function* (name: string) {
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const all = yield* path.fromFileUrl(new URL("../../drizzle", import.meta.url));
  const folder = yield* files.makeTempDirectoryScoped();
  const names = Array.filter(yield* files.readDirectory(all), (one) => String.startsWith("20")(one) && one < name);
  yield* Effect.forEach(names, (one) => files.copy(path.join(all, one), path.join(folder, one)));
  return folder;
});

layer(Layer.merge(NodeServices.layer, TestDatabase.copying))("Migrations", (test) => {
  test.effect("change a table after they have changed what it holds", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = yield* files.makeTempDirectoryScoped();
      yield* Effect.forEach(Record.toEntries(books), ([name, statements]) =>
        Effect.andThen(
          files.makeDirectory(path.join(folder, name)),
          files.writeFileString(path.join(folder, name, "migration.sql"), statements),
        ),
      );
      const database = yield* TestDatabase.empty;

      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql.withTransaction(Postgres.migrate({ migrationsFolder: folder }));
        assert.deepStrictEqual(yield* sql`select total, note from books`, [{ total: 1, note: null }]);
        // oxlint-disable-next-line effecttsgo/strict-effect-provide -- The database is made within the test.
      }).pipe(Effect.provide(TestDatabase.layerOf(database)));
    }),
  );

  test.effect("keep what was agreed with affiliates, whenever they joined", () =>
    Effect.gen(function* () {
      const former = yield* before("20261227110441_affiliate_terms");
      const database = yield* TestDatabase.empty;

      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql.withTransaction(Postgres.migrate({ migrationsFolder: former }));
        yield* sql`insert into currencies (code, decimals) values ('EUR', 2)`;
        const joins = Effect.fnUntraced(function* (code: string, terms: string | null, recurring: boolean, at: string) {
          const email = `${code}@example.org`;
          yield* sql`with owner as (insert into users (email, name, language) values (${email}, ${code}, 'en') returning id),
            customer as (insert into customers (owner_id, email, name, language, currency)
              select id, ${email}, ${code}, 'en', 'EUR' from owner returning id)
            insert into affiliates (customer_id, code, commission, recurring, created_at)
              select id, ${code}, ${terms}::jsonb, ${recurring}, ${at}::timestamptz from customer`;
        });
        yield* joins("usual", null, false, "2026-03-01T12:00:00Z");
        yield* joins("share", `{ "_tag": "Share", "rate": 25000 }`, true, "2026-03-01T12:00:00Z");
        yield* joins("fixed", `{ "_tag": "Fixed", "amount": 500 }`, false, "now");

        yield* sql.withTransaction(Postgres.migrations);
        assert.deepStrictEqual(
          yield* sql`select code, commission, recurring from affiliate_terms
            join affiliates on affiliates.id = affiliate_id order by code`,
          [
            { code: "fixed", commission: { _tag: "Fixed", amount: 500 }, recurring: false },
            { code: "share", commission: { _tag: "Share", rate: 25_000 }, recurring: true },
          ],
        );
        // It holds today already, also where the day begins last, whatever the time zone of the database is.
        assert.deepStrictEqual(
          yield* sql`select code from affiliate_terms join affiliates on affiliates.id = affiliate_id
            where starts_on > (now() at time zone 'Etc/GMT+12')::date`,
          [],
        );
        assert.deepStrictEqual(yield* sql`select count(*)::int as count from affiliates`, [{ count: 3 }]);
        // oxlint-disable-next-line effecttsgo/strict-effect-provide -- The database is made within the test.
      }).pipe(Effect.provide(TestDatabase.layerOf(database)));
    }),
  );

  test.effect("never make a notice of news and offers, in a mailing or in the log", () =>
    Effect.gen(function* () {
      const former = yield* before("20261227180801_mailing_kinds");
      const database = yield* TestDatabase.empty;

      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql.withTransaction(Postgres.migrate({ migrationsFolder: former }));
        const draft = `{ "en": { "subject": "Hello", "body": "Hello" } }`;
        yield* sql`insert into campaigns (name, conditions, draft, is_marketing, portion, minutes)
          values ('Works', '{}', ${draft}::jsonb, false, 50, 5), ('Sale', '{}', ${draft}::jsonb, true, 50, 5)`;
        yield* sql`insert into follow_ups (name, enabled, conditions, draft, is_marketing, since)
          values ('Care', true, '{}', ${draft}::jsonb, false, now()), ('More', true, '{}', ${draft}::jsonb, true, now())`;
        yield* sql`with account as (insert into currencies (code, decimals) values ('EUR', 2) returning code),
          owner as (insert into users (email, name, language) values ('ada@example.org', 'Ada', 'en') returning id),
          customer as (insert into customers (owner_id, email, name, language, currency)
            select id, 'ada@example.org', 'Ada', 'en', code from owner, account returning id)
          insert into email_logs (customer_id, is_own, mail_id, message, kind, names, recipient, language, subject, body, content)
            select id, true, uuidv7(), 'Custom', 'other', '[]', 'ada@example.org', 'en', said, 'Hello',
              jsonb_build_object('_tag', 'Custom', 'draft', ${draft}::jsonb, 'templateId', null, 'isMarketing', said = 'Sale',
                'about', jsonb_build_object('_tag', 'Customer', 'id', id))
            from customer, unnest(array['Sale', 'Works']) as said`;

        yield* sql.withTransaction(Postgres.migrations);
        const offers: ReadonlyArray<{ readonly name: string; readonly kind: MailingKind | null }> = [
          { name: "Sale", kind: "offer" },
          { name: "Works", kind: "notice" },
        ];
        assert.deepStrictEqual(yield* sql`select name, kind from campaigns order by name`, offers);
        assert.deepStrictEqual(yield* sql`select name, kind from follow_ups order by name`, [
          { name: "Care", kind: "notice" },
          { name: "More", kind: "offer" },
        ]);
        const logged = yield* sql<{ readonly name: string; readonly content: unknown }>`
          select subject as name, content from email_logs order by subject`;
        const read = yield* Effect.forEach(logged, ({ content, name }) =>
          Effect.map(Schema.decodeUnknownEffect(Schema.toCodecJson(Message))(content), (message) => ({
            name,
            kind: message._tag === "Custom" ? message.kind : null,
          })),
        );
        assert.deepStrictEqual(read, offers);
        // oxlint-disable-next-line effecttsgo/strict-effect-provide -- The database is made within the test.
      }).pipe(Effect.provide(TestDatabase.layerOf(database)));
    }),
  );

  test.effect("tell the log which colleague had something, as far as one of that name is there", () =>
    Effect.gen(function* () {
      const former = yield* before("20261230033958_colleagues_in_the_log");
      const database = yield* TestDatabase.empty;

      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql.withTransaction(Postgres.migrate({ migrationsFolder: former }));
        const made = sql<{ readonly ada: string; readonly todo: string; readonly step: string }>`
          with role as (insert into roles (name, permissions) values ('Desk', '["all"]') returning id),
            ada as (insert into admins (email, name, role_id, language, notices, password_hash, password_since)
              select 'ada@example.org', 'Ada', id, 'en', '{}', '', now() from role returning id),
            todo as (insert into todos (title, text) values ('Tea', '') returning id),
            step as (insert into todo_steps (todo_id, title, position) select id, 'Water', 0 from todo returning id)
          select ada.id as ada, todo.id as todo, step.id as step from ada, todo, step`;
        const { ada, step, todo } = yield* Effect.fromOption(Array.head(yield* made));
        const of = { todoId: todo, todo: "Tea", about: null };
        const subject = { field: "subject", from: { _tag: "Text", text: "Ada" }, to: { _tag: "Text", text: "Bo" } };
        const ticket = { _tag: "TicketEdited", ticketId: todo, ticket: "T-1", departmentId: null };
        yield* Effect.forEach(
          [
            { _tag: "TodoHanded", ...of, from: "Ada", to: null },
            { _tag: "TodoStepDone", ...of, step: "Water" },
            { ...ticket, changes: [subject, { field: "assignee", from: null, to: { _tag: "Text", text: "Ada" } }] },
            { _tag: "TodoHanded", ...of, from: null, to: "Grace" },
          ],
          (activity) =>
            Effect.flatMap(
              Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(activity),
              (json) => sql`insert into activities (activity, actor) values (${json}::jsonb, 'system')`,
            ),
        );

        yield* sql.withTransaction(Postgres.migrations);
        const known = { _tag: "Colleague", id: ada, name: "Ada" };
        const logged = yield* sql<{ readonly id: string; readonly activity: unknown }>`
          select id, activity from activities order by id`;
        assert.deepStrictEqual(Array.map(logged, Struct.get("activity")), [
          { _tag: "TodoHanded", ...of, from: known, to: null },
          { _tag: "TodoStepDone", ...of, step: "Water", stepId: step },
          { ...ticket, changes: [subject, { field: "assignee", from: null, to: known }] },
          // Nobody of that name is there any more.
          { _tag: "TodoHanded", ...of, from: null, to: { _tag: "Colleague", id: logged[3]?.id, name: "Grace" } },
        ]);
        const isRead = Schema.is(Schema.toEncoded(Schema.toCodecJson(Activity)));
        assert.isTrue(Array.every(logged, ({ activity }) => isRead(activity)));
        // oxlint-disable-next-line effecttsgo/strict-effect-provide -- The database is made within the test.
      }).pipe(Effect.provide(TestDatabase.layerOf(database)));
    }),
  );
});
