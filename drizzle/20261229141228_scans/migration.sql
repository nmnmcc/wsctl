ALTER TABLE "project_files" ADD COLUMN "scan" jsonb DEFAULT '{"_tag":"Passed"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "customer_files" ADD COLUMN "scan" jsonb DEFAULT '{"_tag":"Passed"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "quote_files" ADD COLUMN "scan" jsonb DEFAULT '{"_tag":"Passed"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "scan" jsonb DEFAULT '{"_tag":"Passed"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "downloads" ADD COLUMN "scan" jsonb;--> statement-breakpoint
ALTER TABLE "former_files" ADD COLUMN "scan" jsonb DEFAULT '{"_tag":"Passed"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "sending_files" ADD COLUMN "scan" jsonb DEFAULT '{"_tag":"Passed"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "template_files" ADD COLUMN "scan" jsonb DEFAULT '{"_tag":"Passed"}' NOT NULL;--> statement-breakpoint
ALTER TABLE "project_files" ALTER COLUMN "scan" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "customer_files" ALTER COLUMN "scan" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "quote_files" ALTER COLUMN "scan" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "attachments" ALTER COLUMN "scan" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "former_files" ALTER COLUMN "scan" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "sending_files" ALTER COLUMN "scan" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "template_files" ALTER COLUMN "scan" DROP DEFAULT;--> statement-breakpoint
UPDATE "downloads" SET "scan" = '{"_tag":"Passed"}' WHERE "stored_as" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "project_files_stored_as_index" ON "project_files" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
CREATE INDEX "customer_files_stored_as_index" ON "customer_files" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
CREATE INDEX "quote_files_stored_as_index" ON "quote_files" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
CREATE INDEX "attachments_stored_as_index" ON "attachments" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
CREATE INDEX "downloads_stored_as_index" ON "downloads" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
CREATE INDEX "former_files_stored_as_index" ON "former_files" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
CREATE INDEX "sending_files_stored_as_index" ON "sending_files" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
CREATE INDEX "template_files_stored_as_index" ON "template_files" ("stored_as") WHERE "scan" ->> '_tag' <> 'Passed';--> statement-breakpoint
ALTER TABLE "downloads" DROP CONSTRAINT "downloads_file", ADD CONSTRAINT "downloads_file" CHECK (num_nonnulls("name", "size", "stored_as", "scan") in (0, 4));