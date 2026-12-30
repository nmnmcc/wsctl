ALTER TYPE "invoice_item_kind" ADD VALUE 'adjustment' BEFORE 'domain_register';--> statement-breakpoint
CREATE TABLE "decisions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"customer_id" uuid NOT NULL,
	"order_id" uuid,
	"invoice_id" uuid,
	"service_id" uuid,
	"domain_id" uuid,
	"by" text NOT NULL,
	"reason" jsonb NOT NULL,
	"decision" jsonb NOT NULL,
	"currency" text NOT NULL,
	"created_at" timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT "decisions_about" CHECK (num_nonnulls("order_id", "invoice_id", "service_id", "domain_id") > 0)
);
--> statement-breakpoint
ALTER TABLE "quote_changes" ADD COLUMN "previous_regular_price" bigint;--> statement-breakpoint
ALTER TABLE "quote_changes" ADD COLUMN "regular_price" bigint;--> statement-breakpoint
ALTER TABLE "quote_changes" ADD COLUMN "decided" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "regular_price" bigint;--> statement-breakpoint
ALTER TABLE "upgrades" ADD COLUMN "previous_regular_price" bigint;--> statement-breakpoint
ALTER TABLE "upgrades" ADD COLUMN "regular_price" bigint;--> statement-breakpoint
CREATE INDEX "decisions_customer_id_index" ON "decisions" ("customer_id");--> statement-breakpoint
CREATE INDEX "decisions_order_id_index" ON "decisions" ("order_id");--> statement-breakpoint
CREATE INDEX "decisions_invoice_id_index" ON "decisions" ("invoice_id");--> statement-breakpoint
CREATE INDEX "decisions_service_id_index" ON "decisions" ("service_id");--> statement-breakpoint
CREATE INDEX "decisions_domain_id_index" ON "decisions" ("domain_id");--> statement-breakpoint
CREATE INDEX "decisions_created_at_index" ON "decisions" ("created_at");--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_invoice_id_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_domain_id_domains_id_fkey" FOREIGN KEY ("domain_id") REFERENCES "domains"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_currency_currencies_code_fkey" FOREIGN KEY ("currency") REFERENCES "currencies"("code");--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_regular_price" CHECK ("regular_price" is null or ("regular_price" >= 0 and "promotion_id" is not null));--> statement-breakpoint
ALTER TABLE "invoice_items" DROP CONSTRAINT "invoice_items_service", ADD CONSTRAINT "invoice_items_service" CHECK ("service_id" is null or "kind"::text in ('service', 'setup', 'rest', 'promo', 'adjustment'));--> statement-breakpoint
ALTER TABLE "invoice_items" DROP CONSTRAINT "invoice_items_domain", ADD CONSTRAINT "invoice_items_domain" CHECK ("domain_id" is null or "kind"::text in ('domain_register', 'domain_transfer', 'domain_renew', 'domain_late', 'adjustment'));--> statement-breakpoint
ALTER TABLE "invoice_items" DROP CONSTRAINT "invoice_items_domain_extra", ADD CONSTRAINT "invoice_items_domain_extra" CHECK ("domain_extra_id" is null or "kind"::text in ('domain_extra', 'adjustment'));--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "decisions" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
