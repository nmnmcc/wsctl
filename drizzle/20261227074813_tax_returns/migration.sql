CREATE TABLE "tax_filings" (
	"return_id" uuid,
	"begins_on" date,
	"ends_on" date NOT NULL,
	"note" text NOT NULL,
	"figures" jsonb NOT NULL,
	"admin_id" uuid,
	"filed_at" timestamptz NOT NULL,
	CONSTRAINT "tax_filings_pkey" PRIMARY KEY("return_id","begins_on")
);
--> statement-breakpoint
CREATE TABLE "tax_returns" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"name" text NOT NULL,
	"every" text NOT NULL,
	"scope" jsonb NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"due_months" integer NOT NULL,
	"due_day" integer NOT NULL,
	CONSTRAINT "tax_returns_end" CHECK ("ends_on" is null or "ends_on" >= "starts_on")
);
--> statement-breakpoint
CREATE INDEX "tax_filings_admin_id_index" ON "tax_filings" ("admin_id");--> statement-breakpoint
ALTER TABLE "tax_filings" ADD CONSTRAINT "tax_filings_return_id_tax_returns_id_fkey" FOREIGN KEY ("return_id") REFERENCES "tax_returns"("id");--> statement-breakpoint
ALTER TABLE "tax_filings" ADD CONSTRAINT "tax_filings_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "tax_filings" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "tax_returns" FOR EACH STATEMENT EXECUTE FUNCTION note_change();