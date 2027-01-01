ALTER TABLE "sessions" ADD COLUMN "origin" text;--> statement-breakpoint
ALTER TABLE "sign_ins" ADD COLUMN "origin" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_origin" CHECK ("origin" is null or "admin_id" is null);--> statement-breakpoint
ALTER TABLE "sign_ins" ADD CONSTRAINT "sign_ins_origin" CHECK ("origin" is null or "admin_id" is null);