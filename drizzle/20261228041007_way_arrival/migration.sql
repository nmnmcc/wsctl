ALTER TABLE "ways" ADD COLUMN "arrives_in" integer;--> statement-breakpoint
ALTER TABLE "ways" ADD CONSTRAINT "ways_arrives_in" CHECK ("arrives_in" between 0 and 30);