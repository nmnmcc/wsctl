CREATE TABLE "list_subscribers" (
	"service" text,
	"email" text,
	"reference" text,
	"told" jsonb,
	"is_on" boolean NOT NULL,
	"left_at" timestamptz,
	"refused" jsonb,
	"trouble" text,
	CONSTRAINT "list_subscribers_pkey" PRIMARY KEY("service","email"),
	CONSTRAINT "list_subscribers_left" CHECK ("left_at" is null or not "is_on"),
	CONSTRAINT "list_subscribers_known" CHECK (("reference" is null) = ("told" is null) and ("reference" is not null or not "is_on")),
	CONSTRAINT "list_subscribers_refused" CHECK ("trouble" is not null or "refused" is null and "reference" is not null)
);
--> statement-breakpoint
CREATE TABLE "mailing_lists" (
	"service" text PRIMARY KEY,
	"list" text,
	"compared_at" timestamptz,
	"next_at" timestamptz NOT NULL,
	"stopped_at" timestamptz,
	"trouble" text,
	CONSTRAINT "mailing_lists_stopped" CHECK (("stopped_at" is null) = ("trouble" is null))
);
--> statement-breakpoint
CREATE INDEX "list_subscribers_service_reference_index" ON "list_subscribers" ("service","reference");--> statement-breakpoint
CREATE INDEX "list_subscribers_email_index" ON "list_subscribers" ("email");--> statement-breakpoint
CREATE INDEX "list_subscribers_person" ON "list_subscribers" (("told" ->> 'id'));--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON list_subscribers
    FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON mailing_lists
    FOR EACH STATEMENT EXECUTE FUNCTION note_change();
