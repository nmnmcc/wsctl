CREATE TABLE "canned_files" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"canned_reply_id" uuid NOT NULL,
	"name" text NOT NULL,
	"size" bigint NOT NULL,
	"stored_as" text NOT NULL UNIQUE,
	"store_id" uuid,
	"scan" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attachments" DROP CONSTRAINT "attachments_stored_as_key";--> statement-breakpoint
ALTER TABLE "sending_files" DROP CONSTRAINT "sending_files_stored_as_key";--> statement-breakpoint
DROP INDEX "attachments_stored_as_index";--> statement-breakpoint
CREATE INDEX "attachments_stored_as_index" ON "attachments" ("stored_as");--> statement-breakpoint
DROP INDEX "sending_files_stored_as_index";--> statement-breakpoint
CREATE INDEX "sending_files_stored_as_index" ON "sending_files" ("stored_as");--> statement-breakpoint
CREATE INDEX "attachments_closed" ON "attachments" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
CREATE INDEX "canned_files_canned_reply_id_index" ON "canned_files" ("canned_reply_id");--> statement-breakpoint
CREATE INDEX "canned_files_store_id_index" ON "canned_files" ("store_id");--> statement-breakpoint
CREATE INDEX "canned_files_stored_as_index" ON "canned_files" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
CREATE INDEX "sending_files_closed" ON "sending_files" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
ALTER TABLE "canned_files" ADD CONSTRAINT "canned_files_canned_reply_id_canned_replies_id_fkey" FOREIGN KEY ("canned_reply_id") REFERENCES "canned_replies"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "canned_files" ADD CONSTRAINT "canned_files_store_id_stores_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "canned_files"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
