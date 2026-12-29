ALTER TYPE "daily_task" ADD VALUE 'test_mails' BEFORE 'announce_work';--> statement-breakpoint
CREATE TABLE "mail_trials" (
	"domain" text PRIMARY KEY,
	"mail_id" uuid NOT NULL,
	"recipient" text NOT NULL,
	"is_read" boolean NOT NULL,
	"sent_at" timestamptz NOT NULL,
	"arrived_at" timestamptz,
	"examination" jsonb,
	CONSTRAINT "mail_trials_arrival" CHECK (("arrived_at" is null) = ("examination" is null))
);
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "mail_trials"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
