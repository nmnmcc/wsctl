ALTER TABLE "invoices" ADD COLUMN "last_failed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "joint_payments" ADD COLUMN "last_failed" boolean DEFAULT false NOT NULL;