CREATE TABLE "delivery_server" (
	"id" boolean PRIMARY KEY DEFAULT true,
	"server" jsonb,
	"private_key" bytea,
	"public_key" text,
	CONSTRAINT "delivery_server_one" CHECK ("id"),
	CONSTRAINT "delivery_server_key" CHECK (("private_key" IS NULL) = ("public_key" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "dispatches" ADD COLUMN "to_server" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "delivery_server" FOR EACH STATEMENT EXECUTE FUNCTION note_change();