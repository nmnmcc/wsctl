CREATE TABLE "affiliate_terms" (
	"affiliate_id" uuid,
	"starts_on" date,
	"commission" jsonb,
	"recurring" boolean NOT NULL,
	CONSTRAINT "affiliate_terms_pkey" PRIMARY KEY("affiliate_id","starts_on"),
	CONSTRAINT "affiliate_terms_agreed" CHECK ("commission" is not null or not "recurring")
);
--> statement-breakpoint
-- The day where it begins last, so that it is ahead of today nowhere.
INSERT INTO "affiliate_terms" SELECT "id", ("created_at" AT TIME ZONE 'Etc/GMT+12')::date, "commission", "recurring" FROM "affiliates" WHERE "commission" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "affiliates" DROP CONSTRAINT "affiliates_agreed";--> statement-breakpoint
ALTER TABLE "affiliates" ADD COLUMN "to_bank" boolean;--> statement-breakpoint
ALTER TABLE "affiliates" DROP COLUMN "commission";--> statement-breakpoint
ALTER TABLE "affiliates" DROP COLUMN "recurring";--> statement-breakpoint
ALTER TABLE "affiliate_terms" ADD CONSTRAINT "affiliate_terms_affiliate_id_affiliates_id_fkey" FOREIGN KEY ("affiliate_id") REFERENCES "affiliates"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "affiliate_terms" FOR EACH STATEMENT EXECUTE FUNCTION note_change();