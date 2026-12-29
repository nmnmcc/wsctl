ALTER TABLE "ticket_plans" ADD COLUMN "canned_id" uuid;--> statement-breakpoint
ALTER TABLE "ticket_rules" ADD COLUMN "canned_id" uuid;--> statement-breakpoint
CREATE INDEX "ticket_plans_canned_id_index" ON "ticket_plans" ("canned_id");--> statement-breakpoint
CREATE INDEX "ticket_rules_canned_id_index" ON "ticket_rules" ("canned_id");--> statement-breakpoint
ALTER TABLE "ticket_plans" ADD CONSTRAINT "ticket_plans_canned_id_canned_replies_id_fkey" FOREIGN KEY ("canned_id") REFERENCES "canned_replies"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "ticket_rules" ADD CONSTRAINT "ticket_rules_canned_id_canned_replies_id_fkey" FOREIGN KEY ("canned_id") REFERENCES "canned_replies"("id");