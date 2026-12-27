CREATE TABLE "issue_compensations" (
	"issue_id" uuid PRIMARY KEY,
	"share" bigint NOT NULL,
	"note" text NOT NULL,
	"is_mailed" boolean NOT NULL,
	"admin_id" uuid,
	"created_at" timestamptz NOT NULL,
	CONSTRAINT "issue_compensations_share" CHECK ("share" between 1 and 100000)
);
--> statement-breakpoint
CREATE TABLE "issue_credits" (
	"issue_id" uuid,
	"customer_id" uuid,
	"amount" bigint NOT NULL,
	"given_at" timestamptz,
	CONSTRAINT "issue_credits_pkey" PRIMARY KEY("issue_id","customer_id"),
	CONSTRAINT "issue_credits_amount" CHECK ("amount" > 0)
);
--> statement-breakpoint
CREATE INDEX "issue_compensations_admin_id_index" ON "issue_compensations" ("admin_id");--> statement-breakpoint
CREATE INDEX "issue_credits_customer_id_index" ON "issue_credits" ("customer_id");--> statement-breakpoint
ALTER TABLE "issue_compensations" ADD CONSTRAINT "issue_compensations_issue_id_network_issues_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "network_issues"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "issue_compensations" ADD CONSTRAINT "issue_compensations_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "issue_credits" ADD CONSTRAINT "issue_credits_issue_id_issue_compensations_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "issue_compensations"("issue_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "issue_credits" ADD CONSTRAINT "issue_credits_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "issue_compensations"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "issue_credits"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
