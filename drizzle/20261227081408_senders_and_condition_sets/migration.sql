CREATE TABLE "condition_sets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"name" text NOT NULL UNIQUE,
	"conditions" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "sender" jsonb DEFAULT '{"name":null,"address":null}' NOT NULL;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD COLUMN "sender" jsonb DEFAULT '{"name":null,"address":null}' NOT NULL;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "condition_sets" FOR EACH STATEMENT EXECUTE FUNCTION note_change();