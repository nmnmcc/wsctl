CREATE SCHEMA "adyen";
--> statement-breakpoint
CREATE TABLE "adyen"."disputes" (
	"reference" text PRIMARY KEY,
	"payment" text NOT NULL,
	"told_at" timestamptz NOT NULL
);
--> statement-breakpoint
CREATE TABLE "adyen"."payments" (
	"reference" text PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE "adyen"."requests" (
	"id" text PRIMARY KEY,
	"task" text NOT NULL,
	"reference" text,
	"has_failed" boolean NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "requests_task_index" ON "adyen"."requests" ("task") WHERE not "has_failed";--> statement-breakpoint
CREATE INDEX "requests_reference_index" ON "adyen"."requests" ("reference");