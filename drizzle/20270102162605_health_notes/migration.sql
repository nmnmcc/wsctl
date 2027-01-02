CREATE TABLE "health_notes" (
	"check" text,
	"subject" text,
	"finding" jsonb,
	CONSTRAINT "health_notes_pkey" PRIMARY KEY("check","subject"),
	CONSTRAINT "health_notes_finding" CHECK ("finding" ->> '_tag' = "check")
);
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "health_notes"
	FOR EACH STATEMENT EXECUTE FUNCTION note_change();
