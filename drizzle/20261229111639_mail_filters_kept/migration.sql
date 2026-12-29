ALTER TABLE "incoming_mails" ADD COLUMN "filter_id" uuid;--> statement-breakpoint
ALTER TABLE "mail_filters" ADD COLUMN "spares_customers" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "mail_filters" ALTER COLUMN "spares_customers" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "mail_filters" ADD COLUMN "admin_id" uuid;--> statement-breakpoint
CREATE INDEX "incoming_mails_filter_id_created_at_index" ON "incoming_mails" ("filter_id","created_at");--> statement-breakpoint
ALTER TABLE "incoming_mails" ADD CONSTRAINT "incoming_mails_filter_id_mail_filters_id_fkey" FOREIGN KEY ("filter_id") REFERENCES "mail_filters"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "mail_filters" ADD CONSTRAINT "mail_filters_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE SET NULL;