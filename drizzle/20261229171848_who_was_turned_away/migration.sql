ALTER TYPE "daily_task" ADD VALUE 'place_networks' BEFORE 'announce_work';--> statement-breakpoint
CREATE TABLE "network_countries" (
	"start" inet PRIMARY KEY,
	"country" text
);
--> statement-breakpoint
CREATE TABLE "turned_away" (
	"day" date NOT NULL,
	"by" text NOT NULL,
	"network" cidr,
	"country" text,
	"times" integer NOT NULL,
	CONSTRAINT "turned_away_once" UNIQUE NULLS NOT DISTINCT("day","by","network","country"),
	CONSTRAINT "turned_away_place" CHECK ("network" is null or "country" is null)
);
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "network_countries"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "turned_away"
  FOR EACH STATEMENT EXECUTE FUNCTION note_change();
