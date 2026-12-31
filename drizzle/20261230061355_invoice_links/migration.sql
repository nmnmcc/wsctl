CREATE TABLE "invoice_links" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"dispatch_id" uuid NOT NULL,
	"digest" bytea NOT NULL,
	"invoices" jsonb NOT NULL,
	"from" date NOT NULL,
	"until" date NOT NULL,
	"good_until" date NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dispatches" ADD COLUMN "invoices" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_links_digest_index" ON "invoice_links" ("digest");--> statement-breakpoint
CREATE INDEX "invoice_links_dispatch_id_index" ON "invoice_links" ("dispatch_id");--> statement-breakpoint
ALTER TABLE "invoice_links" ADD CONSTRAINT "invoice_links_dispatch_id_dispatches_id_fkey" FOREIGN KEY ("dispatch_id") REFERENCES "dispatches"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "invoice_links"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
-- What went out earlier had no invoices, and its reminders no words of a template.
UPDATE "email_logs" SET "content" = '{"invoices": null}' || "content" WHERE "content" ->> '_tag' = 'StaffReports';--> statement-breakpoint
UPDATE "email_logs" SET "content" = '{"templateId": null}' || "content" WHERE "content" ->> '_tag' = 'PaymentReminder';
