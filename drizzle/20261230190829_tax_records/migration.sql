ALTER TYPE "daily_task" ADD VALUE 'local_rates' BEFORE 'change_plan';--> statement-breakpoint
CREATE TABLE "tax_records" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"service" text NOT NULL,
	"invoice_id" uuid NOT NULL,
	"correction_id" uuid,
	"of_id" uuid,
	"counts_on" date NOT NULL,
	"state" "submission_state" DEFAULT 'waiting'::"submission_state" NOT NULL,
	"reference" text,
	"tax" bigint,
	"settled_at" timestamptz,
	CONSTRAINT "tax_records_once" UNIQUE NULLS NOT DISTINCT("invoice_id","correction_id","of_id"),
	CONSTRAINT "tax_records_settled" CHECK (("state" = 'waiting') = ("settled_at" is null)),
	CONSTRAINT "tax_records_entered" CHECK (("state" = 'entered') = ("reference" is not null) and ("reference" is null) = ("tax" is null))
);
--> statement-breakpoint
ALTER TABLE "tax_classes" ADD COLUMN "service_code" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX "tax_records_correction_id_index" ON "tax_records" ("correction_id");--> statement-breakpoint
CREATE INDEX "tax_records_of_id_index" ON "tax_records" ("of_id");--> statement-breakpoint
ALTER TABLE "tax_records" ADD CONSTRAINT "tax_records_invoice_id_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id");--> statement-breakpoint
ALTER TABLE "tax_records" ADD CONSTRAINT "tax_records_correction_id_corrections_id_fkey" FOREIGN KEY ("correction_id") REFERENCES "corrections"("id");--> statement-breakpoint
ALTER TABLE "tax_records" ADD CONSTRAINT "tax_records_of_id_tax_records_id_fkey" FOREIGN KEY ("of_id") REFERENCES "tax_records"("id");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "tax_records" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
