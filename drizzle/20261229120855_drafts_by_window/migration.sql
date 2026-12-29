-- What was begun before is a draft of a window in which nobody writes any more.
ALTER TABLE "ticket_drafts" ADD COLUMN "id" uuid DEFAULT uuidv7();--> statement-breakpoint
ALTER TABLE "ticket_drafts" ALTER COLUMN "id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "ticket_drafts" ADD COLUMN "number" integer NOT NULL DEFAULT 0;--> statement-breakpoint
ALTER TABLE "ticket_drafts" ALTER COLUMN "number" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "ticket_drafts" DROP CONSTRAINT "ticket_drafts_pkey";--> statement-breakpoint
ALTER TABLE "ticket_drafts" ADD PRIMARY KEY ("admin_id","id");--> statement-breakpoint
CREATE INDEX "ticket_drafts_ticket_id_index" ON "ticket_drafts" ("ticket_id");