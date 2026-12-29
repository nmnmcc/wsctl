ALTER TABLE "domains" ADD COLUMN "course" jsonb;--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "arrival" jsonb DEFAULT '{"works":[],"isLocked":null}' NOT NULL;