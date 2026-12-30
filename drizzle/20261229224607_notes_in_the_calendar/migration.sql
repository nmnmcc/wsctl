ALTER TABLE "staff_notes" ADD COLUMN "starts_on" date;--> statement-breakpoint
ALTER TABLE "staff_notes" ADD COLUMN "ends_on" date;--> statement-breakpoint
CREATE INDEX "staff_notes_starts_on_index" ON "staff_notes" ("starts_on");--> statement-breakpoint
ALTER TABLE "staff_notes" ADD CONSTRAINT "staff_notes_days" CHECK (("starts_on" is null) = ("ends_on" is null) and ("ends_on" is null or "ends_on" >= "starts_on"));