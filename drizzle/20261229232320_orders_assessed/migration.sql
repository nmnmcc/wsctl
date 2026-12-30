CREATE TYPE "assessment_state" AS ENUM('waiting', 'held', 'passed');--> statement-breakpoint
CREATE TABLE "order_assessments" (
	"order_id" uuid PRIMARY KEY,
	"module" text NOT NULL,
	"state" "assessment_state" DEFAULT 'waiting'::"assessment_state" NOT NULL,
	"finding" jsonb,
	"answered_at" timestamptz,
	CONSTRAINT "order_assessments_answered" CHECK (("state" = 'waiting') = ("finding" is null) and ("finding" is null) = ("answered_at" is null))
);
--> statement-breakpoint
ALTER TABLE "order_assessments" ADD CONSTRAINT "order_assessments_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "order_assessments"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
