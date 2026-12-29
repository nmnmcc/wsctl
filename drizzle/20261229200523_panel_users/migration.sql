CREATE TABLE "panel_users" (
	"server_id" uuid,
	"user" text,
	"customer_id" uuid NOT NULL,
	CONSTRAINT "panel_users_pkey" PRIMARY KEY("server_id","user")
);
--> statement-breakpoint
CREATE INDEX "panel_users_customer" ON "panel_users" ("customer_id","server_id");--> statement-breakpoint
ALTER TABLE "panel_users" ADD CONSTRAINT "panel_users_server_id_servers_id_fkey" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "panel_users" ADD CONSTRAINT "panel_users_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id");--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "panel_users"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
