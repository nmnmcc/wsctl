CREATE TABLE "promotion_refusals" (
	"promotion_id" uuid,
	"rule" text,
	"times" integer NOT NULL,
	CONSTRAINT "promotion_refusals_pkey" PRIMARY KEY("promotion_id","rule")
);
--> statement-breakpoint
ALTER TABLE "promotion_refusals" ADD CONSTRAINT "promotion_refusals_promotion_id_promotions_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "promotion_refusals" FOR EACH STATEMENT EXECUTE FUNCTION note_change();