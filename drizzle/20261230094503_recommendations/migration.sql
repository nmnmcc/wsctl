CREATE TABLE "product_recommendations" (
	"product_id" uuid,
	"recommended_id" uuid,
	"position" integer NOT NULL,
	"reason" jsonb DEFAULT '{}' NOT NULL,
	CONSTRAINT "product_recommendations_pkey" PRIMARY KEY("product_id","recommended_id"),
	CONSTRAINT "product_recommendations_other" CHECK ("product_id" <> "recommended_id")
);
--> statement-breakpoint
CREATE INDEX "product_recommendations_recommended_id_index" ON "product_recommendations" ("recommended_id");--> statement-breakpoint
ALTER TABLE "product_recommendations" ADD CONSTRAINT "product_recommendations_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "product_recommendations" ADD CONSTRAINT "product_recommendations_recommended_id_products_id_fkey" FOREIGN KEY ("recommended_id") REFERENCES "products"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "product_recommendations" FOR EACH STATEMENT EXECUTE FUNCTION note_change();