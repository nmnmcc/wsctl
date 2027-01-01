CREATE TYPE "evidence_kind" AS ENUM('receipt', 'communication', 'contract', 'service', 'cancellation', 'refund', 'other');--> statement-breakpoint
CREATE TABLE "dispute_files" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"dispute_id" uuid NOT NULL,
	"kind" "evidence_kind" NOT NULL,
	"name" text NOT NULL,
	"size" bigint NOT NULL,
	"stored_as" text NOT NULL UNIQUE,
	"store_id" uuid,
	CONSTRAINT "dispute_files_dispute_id_kind_unique" UNIQUE("dispute_id","kind")
);
--> statement-breakpoint
ALTER TABLE "disputes" ADD COLUMN "fee" bigint;--> statement-breakpoint
ALTER TABLE "disputes" ADD COLUMN "takes_back" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "disputes" ALTER COLUMN "takes_back" DROP DEFAULT;--> statement-breakpoint
CREATE INDEX "dispute_files_store_id_index" ON "dispute_files" ("store_id");--> statement-breakpoint
ALTER TABLE "dispute_files" ADD CONSTRAINT "dispute_files_dispute_id_disputes_id_fkey" FOREIGN KEY ("dispute_id") REFERENCES "disputes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "dispute_files" ADD CONSTRAINT "dispute_files_store_id_stores_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "dispute_files"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
