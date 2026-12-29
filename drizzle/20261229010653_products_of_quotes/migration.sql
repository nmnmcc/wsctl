ALTER TYPE "invoice_item_kind" ADD VALUE 'rest' BEFORE 'promo';--> statement-breakpoint
ALTER TABLE "quote_items" ADD COLUMN "product_id" uuid;--> statement-breakpoint
ALTER TABLE "quote_items" ADD COLUMN "cycle" "cycle";--> statement-breakpoint
ALTER TABLE "quote_items" ADD COLUMN "domain" text;--> statement-breakpoint
CREATE INDEX "quote_items_product_id_index" ON "quote_items" ("product_id");--> statement-breakpoint
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_cycle" CHECK ("product_id" is null or "cycle" is not null);--> statement-breakpoint
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_order" CHECK ("product_id" is null or not "is_change");--> statement-breakpoint
ALTER TABLE "invoice_items" DROP CONSTRAINT "invoice_items_service", ADD CONSTRAINT "invoice_items_service" CHECK ("service_id" is null or "kind"::text in ('service', 'setup', 'rest', 'promo'));