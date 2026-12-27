ALTER TABLE "look_files" ADD COLUMN "size" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "look_files" ALTER COLUMN "size" DROP DEFAULT;