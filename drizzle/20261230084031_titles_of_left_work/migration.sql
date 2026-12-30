-- What was left to the staff is known by the name of its domain. Without that domain, it is a to-do like any other.
UPDATE "todos" SET "title" = "domains"."name" FROM "domains" WHERE "todos"."work" IS NOT NULL AND "domains"."id" = ("todos"."about" ->> 'id')::uuid;--> statement-breakpoint
UPDATE "todos" SET "work" = NULL WHERE "work" IS NOT NULL AND NOT EXISTS (SELECT FROM "domains" WHERE "domains"."id" = ("todos"."about" ->> 'id')::uuid);
