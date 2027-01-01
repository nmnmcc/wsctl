ALTER TABLE "products" ADD COLUMN "tagline" jsonb DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "label" jsonb DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "picture_id" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_picture_id_pictures_id_fkey" FOREIGN KEY ("picture_id") REFERENCES "pictures"("id") ON DELETE SET NULL;--> statement-breakpoint
-- What was kept of a product before had none of these. Without them nobody could read its texts any more.
UPDATE "product_versions" SET "value" = '{"tagline":{},"label":{},"pictureId":null}'::jsonb || "value";
