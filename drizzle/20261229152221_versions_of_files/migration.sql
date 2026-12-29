CREATE TABLE "download_versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"download_id" uuid NOT NULL,
	"number" text,
	"published_on" date NOT NULL,
	"notes" jsonb NOT NULL,
	"url" text,
	"name" text,
	"size" bigint,
	"stored_as" text UNIQUE,
	"store_id" uuid,
	"scan" jsonb,
	"checked_at" timestamptz,
	"problem" jsonb,
	"downloads" bigint DEFAULT 0 NOT NULL,
	"is_announced" boolean NOT NULL,
	"mailed" integer,
	"kept_until" timestamptz,
	CONSTRAINT "download_versions_place" CHECK (num_nonnulls("url", "stored_as") = 1),
	CONSTRAINT "download_versions_file" CHECK (num_nonnulls("name", "size", "stored_as", "scan") in (0, 4)),
	CONSTRAINT "download_versions_store" CHECK ("store_id" is null or "stored_as" is not null),
	CONSTRAINT "download_versions_problem" CHECK ("problem" is null or "checked_at" is not null),
	CONSTRAINT "download_versions_mailed" CHECK ("mailed" is null or "is_announced")
);
--> statement-breakpoint
-- The file of each download is its first version, and those that it took the place of are withdrawn ones.
INSERT INTO "download_versions" ("id", "download_id", "published_on", "notes", "name", "size", "stored_as", "store_id", "scan", "is_announced", "kept_until")
SELECT "id", "download_id", ("kept_until" - interval '30 days')::date, '{}', "name", "size", "stored_as", "store_id", "scan", false, "kept_until" FROM "former_files";--> statement-breakpoint
INSERT INTO "download_versions" ("download_id", "published_on", "notes", "url", "name", "size", "stored_as", "store_id", "scan", "checked_at", "problem", "downloads", "is_announced")
SELECT "id", "updated_at"::date, '{}', "url", "name", "size", "stored_as", "store_id", "scan", "checked_at", "problem", "downloads", false FROM "downloads";--> statement-breakpoint
ALTER TABLE "downloads" DROP CONSTRAINT "downloads_store_id_stores_id_fkey";--> statement-breakpoint
DROP TABLE "former_files";--> statement-breakpoint
ALTER TABLE "downloads" DROP CONSTRAINT "downloads_stored_as_key";--> statement-breakpoint
ALTER TABLE "downloads" DROP CONSTRAINT "downloads_place";--> statement-breakpoint
ALTER TABLE "downloads" DROP CONSTRAINT "downloads_file";--> statement-breakpoint
ALTER TABLE "downloads" DROP CONSTRAINT "downloads_store";--> statement-breakpoint
ALTER TABLE "downloads" DROP CONSTRAINT "downloads_problem";--> statement-breakpoint
DROP INDEX "downloads_store_id_index";--> statement-breakpoint
DROP INDEX "downloads_stored_as_index";--> statement-breakpoint
ALTER TABLE "downloads" DROP COLUMN "url";--> statement-breakpoint
ALTER TABLE "downloads" DROP COLUMN "name";--> statement-breakpoint
ALTER TABLE "downloads" DROP COLUMN "size";--> statement-breakpoint
ALTER TABLE "downloads" DROP COLUMN "stored_as";--> statement-breakpoint
ALTER TABLE "downloads" DROP COLUMN "updated_at";--> statement-breakpoint
ALTER TABLE "downloads" DROP COLUMN "store_id";--> statement-breakpoint
ALTER TABLE "downloads" DROP COLUMN "checked_at";--> statement-breakpoint
ALTER TABLE "downloads" DROP COLUMN "problem";--> statement-breakpoint
ALTER TABLE "downloads" DROP COLUMN "scan";--> statement-breakpoint
CREATE INDEX "download_versions_download_id_published_on_id_index" ON "download_versions" ("download_id","published_on","id");--> statement-breakpoint
CREATE UNIQUE INDEX "download_versions_number_taken" ON "download_versions" ("download_id","number") WHERE "kept_until" is null;--> statement-breakpoint
CREATE INDEX "download_versions_store_id_index" ON "download_versions" ("store_id");--> statement-breakpoint
CREATE INDEX "download_versions_stored_as_index" ON "download_versions" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
CREATE INDEX "download_versions_to_tell" ON "download_versions" ("id") WHERE "is_announced" and "mailed" is null and "kept_until" is null;--> statement-breakpoint
ALTER TABLE "download_versions" ADD CONSTRAINT "download_versions_download_id_downloads_id_fkey" FOREIGN KEY ("download_id") REFERENCES "downloads"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "download_versions" ADD CONSTRAINT "download_versions_store_id_stores_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "download_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
