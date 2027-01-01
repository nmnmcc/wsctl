CREATE TYPE "domain_work" AS ENUM('register', 'transfer', 'renew');--> statement-breakpoint
CREATE TABLE "domain_orders" (
	"domain_id" uuid PRIMARY KEY,
	"work" "domain_work" NOT NULL,
	"digest" bytea NOT NULL,
	"recipient" text NOT NULL,
	"sent_at" timestamptz NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tlds" ADD COLUMN "orders_to" text;--> statement-breakpoint
CREATE UNIQUE INDEX "domain_orders_digest_index" ON "domain_orders" ("digest");--> statement-breakpoint
ALTER TABLE "domain_orders" ADD CONSTRAINT "domain_orders_domain_id_domains_id_fkey" FOREIGN KEY ("domain_id") REFERENCES "domains"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "domain_orders"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
