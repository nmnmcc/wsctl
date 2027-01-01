CREATE TABLE "bundle_products" (
	"bundle_id" uuid,
	"product_id" uuid,
	CONSTRAINT "bundle_products_pkey" PRIMARY KEY("bundle_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "bundles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"slug" text NOT NULL CONSTRAINT "bundles_slug_taken" UNIQUE,
	"name" jsonb NOT NULL,
	"description" jsonb NOT NULL,
	"group_id" uuid,
	"parts" jsonb NOT NULL,
	"sums" jsonb,
	"recurring" boolean NOT NULL,
	"starts_on" date,
	"ends_on" date,
	"max_uses" integer,
	"is_stopped" boolean DEFAULT false NOT NULL,
	CONSTRAINT "bundles_dates" CHECK ("ends_on" >= "starts_on"),
	CONSTRAINT "bundles_limits" CHECK (coalesce("max_uses" > 0, true))
);
--> statement-breakpoint
CREATE TABLE "order_bundles" (
	"order_id" uuid,
	"bundle_id" uuid,
	"times" integer NOT NULL,
	CONSTRAINT "order_bundles_pkey" PRIMARY KEY("order_id","bundle_id"),
	CONSTRAINT "order_bundles_times" CHECK ("times" > 0)
);
--> statement-breakpoint
CREATE INDEX "bundle_products_product_id_index" ON "bundle_products" ("product_id");--> statement-breakpoint
CREATE INDEX "bundles_group_id_index" ON "bundles" ("group_id");--> statement-breakpoint
CREATE INDEX "order_bundles_bundle_id_index" ON "order_bundles" ("bundle_id");--> statement-breakpoint
ALTER TABLE "bundle_products" ADD CONSTRAINT "bundle_products_bundle_id_bundles_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "bundles"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "bundle_products" ADD CONSTRAINT "bundle_products_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id");--> statement-breakpoint
ALTER TABLE "bundles" ADD CONSTRAINT "bundles_group_id_product_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "product_groups"("id");--> statement-breakpoint
ALTER TABLE "order_bundles" ADD CONSTRAINT "order_bundles_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "order_bundles" ADD CONSTRAINT "order_bundles_bundle_id_bundles_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "bundles"("id");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "bundles" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "bundle_products" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "order_bundles" FOR EACH STATEMENT EXECUTE FUNCTION note_change();