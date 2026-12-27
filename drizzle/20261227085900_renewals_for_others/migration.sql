ALTER TYPE "invoice_item_kind" ADD VALUE 'domain_renew_other' BEFORE 'upgrade';--> statement-breakpoint
CREATE TABLE "renewals_for_others" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"domain_id" uuid,
	"name" text NOT NULL,
	"years" integer NOT NULL,
	"made_at" timestamptz,
	"created_at" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "renewals_for_others_years" CHECK ("years" between 1 and 10)
);
--> statement-breakpoint
ALTER TABLE "invoice_items" ADD COLUMN "renewal_for_other_id" uuid;--> statement-breakpoint
CREATE INDEX "invoice_items_renewal_for_other_id_index" ON "invoice_items" ("renewal_for_other_id");--> statement-breakpoint
CREATE INDEX "renewals_for_others_domain_id_index" ON "renewals_for_others" ("domain_id");--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_renewal_for_other_id_renewals_for_others_id_fkey" FOREIGN KEY ("renewal_for_other_id") REFERENCES "renewals_for_others"("id");--> statement-breakpoint
ALTER TABLE "renewals_for_others" ADD CONSTRAINT "renewals_for_others_domain_id_domains_id_fkey" FOREIGN KEY ("domain_id") REFERENCES "domains"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_renewal_for_other" CHECK (("renewal_for_other_id" is not null) = ("kind"::text = 'domain_renew_other'));--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "renewals_for_others"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
