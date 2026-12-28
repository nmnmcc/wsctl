-- Articles that are there keep the address that they have, which is their ID.
ALTER TABLE "articles" ADD COLUMN "slug" text;--> statement-breakpoint
UPDATE "articles" SET "slug" = "id"::text;--> statement-breakpoint
ALTER TABLE "articles" ALTER COLUMN "slug" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "articles" ADD CONSTRAINT "articles_slug_taken" UNIQUE("slug");
