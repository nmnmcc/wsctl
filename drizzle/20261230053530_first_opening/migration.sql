ALTER TABLE "site_closings" ADD COLUMN "is_first" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "activities_saved" ON "activities" (("activity" ->> 'record'),"created_at") WHERE "activity" ->> '_tag' = 'RecordSaved';--> statement-breakpoint
CREATE UNIQUE INDEX "site_closings_first" ON "site_closings" ("is_first") WHERE "is_first";