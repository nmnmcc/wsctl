CREATE TABLE "promotion_needs" (
	"promotion_id" uuid,
	"product_id" uuid,
	CONSTRAINT "promotion_needs_pkey" PRIMARY KEY("promotion_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "subject" jsonb DEFAULT '{"_tag":"Products"}' NOT NULL;--> statement-breakpoint
-- None of the codes for domains took anything off renewals so far.
UPDATE "promotions" SET "subject" = jsonb_build_object(
	'_tag', 'Domains',
	'extensions', "domains" -> 'extensions',
	'kinds', CASE WHEN jsonb_array_length("domains" -> 'kinds') = 0 THEN '["register","transfer"]'::jsonb ELSE "domains" -> 'kinds' END,
	'years', "domains" -> 'years'
) WHERE "domains" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "minimum" jsonb;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "needs_present" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "lowered_amount" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "lowered_by" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "promotions" DROP COLUMN "domains";--> statement-breakpoint
ALTER TABLE "promotion_needs" ADD CONSTRAINT "promotion_needs_promotion_id_promotions_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "promotion_needs" ADD CONSTRAINT "promotion_needs_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "promotion_needs" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
