ALTER TABLE "network_issues" ADD COLUMN "assignee_id" uuid;--> statement-breakpoint
CREATE INDEX "network_issues_assignee_id_index" ON "network_issues" ("assignee_id");--> statement-breakpoint
ALTER TABLE "network_issues" ADD CONSTRAINT "network_issues_assignee_id_admins_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "admins"("id") ON DELETE SET NULL;