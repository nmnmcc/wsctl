ALTER TABLE "price_changes" ADD COLUMN "template_id" uuid;--> statement-breakpoint
ALTER TABLE "price_changes" ADD COLUMN "drafted" integer;--> statement-breakpoint
CREATE INDEX "price_changes_template_id_index" ON "price_changes" ("template_id");--> statement-breakpoint
ALTER TABLE "price_changes" ADD CONSTRAINT "price_changes_template_id_mail_templates_id_fkey" FOREIGN KEY ("template_id") REFERENCES "mail_templates"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "price_changes" ADD CONSTRAINT "price_changes_drafted" CHECK ("drafted" is null or num_nonnulls("noticed_at", "listed_at", "withdrawn_at") = 0);--> statement-breakpoint
UPDATE "price_changes" SET "change" = jsonb_set("change", '{price,ending}', 'null') WHERE "change" -> 'price' ->> '_tag' IN ('Raised', 'RaisedByShare', 'Lowered', 'LoweredByShare');