CREATE TABLE "ip_assignments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"range_id" uuid,
	"ip" inet NOT NULL,
	"service_id" uuid NOT NULL,
	"given_at" timestamptz NOT NULL,
	"returned_at" timestamptz,
	CONSTRAINT "ip_assignments_range" CHECK ("returned_at" is not null or "range_id" is not null),
	CONSTRAINT "ip_assignments_returned" CHECK ("returned_at" >= "given_at")
);
--> statement-breakpoint
CREATE TABLE "ip_range_servers" (
	"range_id" uuid,
	"server_id" uuid,
	CONSTRAINT "ip_range_servers_pkey" PRIMARY KEY("range_id","server_id")
);
--> statement-breakpoint
CREATE TABLE "ip_ranges" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"name" text NOT NULL,
	"network" cidr NOT NULL,
	"gateway" inet NOT NULL,
	"first" inet,
	"last" inet,
	"kept" jsonb NOT NULL,
	CONSTRAINT "ip_ranges_gateway" CHECK (family("gateway") = family("network")),
	CONSTRAINT "ip_ranges_first" CHECK ("first" <<= "network"),
	CONSTRAINT "ip_ranges_last" CHECK ("last" <<= "network" and "first" <= "last")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "ip_assignments_ip_taken" ON "ip_assignments" ("ip") WHERE "returned_at" is null;--> statement-breakpoint
CREATE INDEX "ip_assignments_ip_index" ON "ip_assignments" ("ip");--> statement-breakpoint
CREATE INDEX "ip_assignments_range_id_index" ON "ip_assignments" ("range_id");--> statement-breakpoint
CREATE INDEX "ip_assignments_service_id_index" ON "ip_assignments" ("service_id");--> statement-breakpoint
CREATE INDEX "ip_range_servers_server_id_index" ON "ip_range_servers" ("server_id");--> statement-breakpoint
ALTER TABLE "ip_assignments" ADD CONSTRAINT "ip_assignments_range_id_ip_ranges_id_fkey" FOREIGN KEY ("range_id") REFERENCES "ip_ranges"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "ip_assignments" ADD CONSTRAINT "ip_assignments_service_id_services_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ip_range_servers" ADD CONSTRAINT "ip_range_servers_range_id_ip_ranges_id_fkey" FOREIGN KEY ("range_id") REFERENCES "ip_ranges"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "ip_range_servers" ADD CONSTRAINT "ip_range_servers_server_id_servers_id_fkey" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "ip_ranges" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "ip_range_servers" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "ip_assignments" FOR EACH STATEMENT EXECUTE FUNCTION note_change();
