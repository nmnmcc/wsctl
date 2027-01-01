CREATE TABLE "former_addresses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"source" text NOT NULL,
	"from" text NOT NULL,
	"to" jsonb NOT NULL,
	CONSTRAINT "former_addresses_taken" UNIQUE("source","from","to")
);--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "former_addresses"
	FOR EACH STATEMENT EXECUTE FUNCTION note_change();
