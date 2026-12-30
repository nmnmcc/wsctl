CREATE TABLE "tax_classes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"name" text NOT NULL,
	"code" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "tax_class_id" uuid;--> statement-breakpoint
ALTER TABLE "tax_rules" ADD COLUMN "tax_class_id" uuid;--> statement-breakpoint
ALTER TABLE "tax_rules" ADD COLUMN "divided" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tlds" ADD COLUMN "tax_class_id" uuid;--> statement-breakpoint
ALTER TABLE "billables" ADD COLUMN "tax_class_id" uuid;--> statement-breakpoint
ALTER TABLE "corrections" ADD COLUMN "charges" jsonb;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD COLUMN "tax_class_id" uuid;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD COLUMN "code" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "taxes" jsonb;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "charges" jsonb;--> statement-breakpoint
ALTER TABLE "quote_items" ADD COLUMN "tax_class_id" uuid;--> statement-breakpoint
ALTER TABLE "ticket_fees" ADD COLUMN "tax_class_id" uuid;--> statement-breakpoint
DROP INDEX "tax_rules_region_taken";--> statement-breakpoint
CREATE UNIQUE INDEX "tax_rules_region_taken" ON "tax_rules" ("level",coalesce("tax_class_id"::text, ''),coalesce("country", ''),lower(coalesce("area", '')));--> statement-breakpoint
CREATE UNIQUE INDEX "tax_classes_name_taken" ON "tax_classes" (lower("name"));--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_tax_class_id_tax_classes_id_fkey" FOREIGN KEY ("tax_class_id") REFERENCES "tax_classes"("id");--> statement-breakpoint
ALTER TABLE "tax_rules" ADD CONSTRAINT "tax_rules_tax_class_id_tax_classes_id_fkey" FOREIGN KEY ("tax_class_id") REFERENCES "tax_classes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "tlds" ADD CONSTRAINT "tlds_tax_class_id_tax_classes_id_fkey" FOREIGN KEY ("tax_class_id") REFERENCES "tax_classes"("id");--> statement-breakpoint
ALTER TABLE "billables" ADD CONSTRAINT "billables_tax_class_id_tax_classes_id_fkey" FOREIGN KEY ("tax_class_id") REFERENCES "tax_classes"("id");--> statement-breakpoint
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_tax_class_id_tax_classes_id_fkey" FOREIGN KEY ("tax_class_id") REFERENCES "tax_classes"("id");--> statement-breakpoint
ALTER TABLE "ticket_fees" ADD CONSTRAINT "ticket_fees_tax_class_id_tax_classes_id_fkey" FOREIGN KEY ("tax_class_id") REFERENCES "tax_classes"("id");--> statement-breakpoint
ALTER TABLE "tax_rules" ADD CONSTRAINT "tax_rules_divided" CHECK (not "divided" or ("country" is not null and "country" = 'IN' and "area" is null and "level" = 1 and "follows" is null));