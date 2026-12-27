ALTER TABLE "price_changes" ADD COLUMN "spares_unlisted" boolean;--> statement-breakpoint
ALTER TABLE "price_changes" ADD COLUMN "spares_promoted" boolean;--> statement-breakpoint
-- What was chosen for the changes so far is not known. This is what their forms begin with.
UPDATE "price_changes" SET "spares_unlisted" = "change" ->> '_tag' = 'Product', "spares_promoted" = true;--> statement-breakpoint
ALTER TABLE "price_changes" ALTER COLUMN "spares_unlisted" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "price_changes" ALTER COLUMN "spares_promoted" SET NOT NULL;
