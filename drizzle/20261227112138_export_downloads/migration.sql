ALTER TABLE "exports" ADD COLUMN "downloaded_at" timestamptz;--> statement-breakpoint
ALTER TABLE "exports" ADD COLUMN "downloaded_by" uuid;--> statement-breakpoint
ALTER TABLE "exports" ADD CONSTRAINT "exports_downloaded_by_admins_id_fkey" FOREIGN KEY ("downloaded_by") REFERENCES "admins"("id") ON DELETE SET NULL;