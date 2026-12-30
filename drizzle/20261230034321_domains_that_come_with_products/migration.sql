ALTER TABLE "products" ADD COLUMN "included_domain" jsonb;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "included_in" uuid;--> statement-breakpoint
CREATE INDEX "domains_included_in_index" ON "domains" ("included_in") WHERE "included_in" is not null;--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_included_in_services_id_fkey" FOREIGN KEY ("included_in") REFERENCES "services"("id") ON DELETE SET NULL;