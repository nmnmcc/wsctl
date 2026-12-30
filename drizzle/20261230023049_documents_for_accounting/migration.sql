CREATE TYPE "submission_state" AS ENUM('waiting', 'entered', 'failed');--> statement-breakpoint
CREATE TABLE "submissions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"bookkeeper" text NOT NULL,
	"invoice_id" uuid NOT NULL,
	"correction_id" uuid,
	"state" "submission_state" DEFAULT 'waiting'::"submission_state" NOT NULL,
	"customer" text,
	"address" text,
	"settled_at" timestamptz,
	CONSTRAINT "submissions_once" UNIQUE NULLS NOT DISTINCT("bookkeeper","invoice_id","correction_id"),
	CONSTRAINT "submissions_settled" CHECK (("state" = 'waiting') = ("settled_at" is null)),
	CONSTRAINT "submissions_customer" CHECK ("state" <> 'entered' or "customer" is not null),
	CONSTRAINT "submissions_address" CHECK ("address" is null or "state" = 'entered')
);
--> statement-breakpoint
CREATE INDEX "submissions_invoice_id_index" ON "submissions" ("invoice_id");--> statement-breakpoint
CREATE INDEX "submissions_correction_id_index" ON "submissions" ("correction_id");--> statement-breakpoint
CREATE INDEX "submissions_bookkeeper_settled_at_index" ON "submissions" ("bookkeeper","settled_at");--> statement-breakpoint
CREATE INDEX "submissions_waiting" ON "submissions" ("bookkeeper","id") WHERE "state" = 'waiting';--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_invoice_id_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id");--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_correction_id_corrections_id_fkey" FOREIGN KEY ("correction_id") REFERENCES "corrections"("id");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "submissions"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
