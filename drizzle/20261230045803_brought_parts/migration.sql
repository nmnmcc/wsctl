CREATE TABLE "brought_parts" (
	"kind" text,
	"name" text,
	"plugin" text NOT NULL,
	CONSTRAINT "brought_parts_pkey" PRIMARY KEY("kind","name")
);--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "brought_parts"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
