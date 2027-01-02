ALTER TABLE "page_versions" ADD COLUMN "is_kept" boolean;--> statement-breakpoint
-- Nobody knows any more as what an earlier version was published, so only what everyone reads now is taken for that.
UPDATE "page_versions" SET "is_kept" = EXISTS (
  SELECT FROM "own_pages"
  WHERE "own_pages"."id" = "page_id" AND "is_shown" AND "use"->>'_tag' <> 'Ordinary'
    AND "number" = (SELECT max("other"."number") FROM "page_versions" "other" WHERE "other"."page_id" = "own_pages"."id")
);--> statement-breakpoint
ALTER TABLE "page_versions" ALTER COLUMN "is_kept" SET NOT NULL;
