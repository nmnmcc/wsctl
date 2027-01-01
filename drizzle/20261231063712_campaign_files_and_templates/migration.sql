-- A value that is added to an enumeration cannot be used before the end of the transaction, so the status is of a new one.
ALTER TABLE "campaigns" DROP CONSTRAINT "campaigns_times", DROP CONSTRAINT "campaigns_halt";--> statement-breakpoint
DROP INDEX "campaigns_open";--> statement-breakpoint
ALTER TYPE "campaign_status" RENAME TO "campaign_status_before";--> statement-breakpoint
CREATE TYPE "campaign_status" AS ENUM('template', 'draft', 'scheduled', 'sending', 'paused', 'sent', 'cancelled');--> statement-breakpoint
ALTER TABLE "campaigns" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "campaigns" ALTER COLUMN "status" SET DATA TYPE "campaign_status" USING "status"::text::"campaign_status";--> statement-breakpoint
ALTER TABLE "campaigns" ALTER COLUMN "status" SET DEFAULT 'draft'::"campaign_status";--> statement-breakpoint
DROP TYPE "campaign_status_before";--> statement-breakpoint
CREATE INDEX "campaigns_open" ON "campaigns" ("id") WHERE "status" in ('scheduled', 'sending');--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_halt" CHECK ("halt" is null or "status" in ('draft', 'paused'));--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_times" CHECK (("starts_at" is null) = ("status" in ('template', 'draft')) and ("next_at" is null) = ("status" <> 'sending')
        and ("goes_on_since" is null) = ("status" <> 'sending')
        and ("ended_at" is null) = ("status" not in ('sent', 'cancelled')));--> statement-breakpoint
CREATE TABLE "campaign_files" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"campaign_id" uuid NOT NULL,
	"name" text NOT NULL,
	"size" bigint NOT NULL,
	"stored_as" text NOT NULL,
	"store_id" uuid,
	"scan" jsonb NOT NULL,
	CONSTRAINT "campaign_files_campaign_id_stored_as_unique" UNIQUE("campaign_id","stored_as")
);
--> statement-breakpoint
CREATE INDEX "campaign_files_stored_as_index" ON "campaign_files" ("stored_as");--> statement-breakpoint
CREATE INDEX "campaign_files_store_id_index" ON "campaign_files" ("store_id");--> statement-breakpoint
CREATE INDEX "campaign_files_closed" ON "campaign_files" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
ALTER TABLE "campaign_files" ADD CONSTRAINT "campaign_files_campaign_id_campaigns_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "campaign_files" ADD CONSTRAINT "campaign_files_store_id_stores_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON campaign_files
    FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
-- What a template names has to be there for the campaigns that begin with it.
CREATE OR REPLACE FUNCTION keep_named() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    named jsonpath := format('$.**.%I[*] ? (@ == "%s")', TG_ARGV[0], OLD.id);
BEGIN
    IF EXISTS (SELECT FROM hooks WHERE conditions @? named)
        OR EXISTS (SELECT FROM ticket_rules WHERE conditions @? named)
        OR EXISTS (SELECT FROM follow_ups WHERE conditions @? named)
        OR EXISTS (SELECT FROM campaigns WHERE status IN ('template', 'draft', 'scheduled') AND conditions @? named) THEN
        PERFORM violates('in_use', 'a condition names this');
    END IF;
    RETURN NULL;
END $$;
