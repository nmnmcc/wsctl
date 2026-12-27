ALTER TABLE "canned_replies" ADD COLUMN "changed_at" timestamptz;--> statement-breakpoint
ALTER TABLE "canned_replies" ADD COLUMN "changed_by_id" uuid;--> statement-breakpoint
ALTER TABLE "canned_reply_uses" ADD COLUMN "is_rewritten" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "canned_replies" ADD CONSTRAINT "canned_replies_changed_by_id_admins_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "admins"("id") ON DELETE SET NULL;