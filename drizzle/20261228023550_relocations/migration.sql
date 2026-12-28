CREATE TABLE "relocations" (
	"service_id" uuid PRIMARY KEY,
	"step" text NOT NULL,
	"from_id" uuid NOT NULL,
	"to_id" uuid NOT NULL,
	"username" text NOT NULL,
	"domain" text,
	"ssh_port" integer NOT NULL,
	"kept_for" integer NOT NULL,
	"is_mailed" boolean NOT NULL,
	"starts_at" timestamptz NOT NULL,
	"work" text,
	"begun_at" timestamptz,
	"moved_at" timestamptz,
	"failure" jsonb,
	"doubt" text,
	"next_at" timestamptz,
	"ended_at" timestamptz,
	CONSTRAINT "relocations_elsewhere" CHECK ("from_id" <> "to_id"),
	CONSTRAINT "relocations_ended" CHECK (num_nonnulls("next_at", "ended_at") = 1),
	CONSTRAINT "relocations_step" CHECK (("step" in ('done', 'failed', 'cancelled')) = ("ended_at" is not null)),
	CONSTRAINT "relocations_moved" CHECK (("step" in ('left', 'done')) = ("moved_at" is not null)),
	CONSTRAINT "relocations_fetched" CHECK ("step" not in ('fetching', 'stopping', 'left', 'done') or "work" is not null),
	CONSTRAINT "relocations_failure" CHECK ("step" = 'stopping' or ("step" = 'failed') = ("failure" is not null))
);
--> statement-breakpoint
CREATE INDEX "relocations_next_at_index" ON "relocations" ("next_at") WHERE "next_at" is not null;--> statement-breakpoint
CREATE INDEX "relocations_from_id_index" ON "relocations" ("from_id");--> statement-breakpoint
CREATE INDEX "relocations_to_id_index" ON "relocations" ("to_id");--> statement-breakpoint
ALTER TABLE "relocations" ADD CONSTRAINT "relocations_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id");--> statement-breakpoint
ALTER TABLE "relocations" ADD CONSTRAINT "relocations_from_id_servers_id_fkey" FOREIGN KEY ("from_id") REFERENCES "servers"("id");--> statement-breakpoint
ALTER TABLE "relocations" ADD CONSTRAINT "relocations_to_id_servers_id_fkey" FOREIGN KEY ("to_id") REFERENCES "servers"("id");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "relocations" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
