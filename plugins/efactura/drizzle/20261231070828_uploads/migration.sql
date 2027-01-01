CREATE SCHEMA "efactura";
--> statement-breakpoint
CREATE TABLE "efactura"."grants" (
	"mark" text PRIMARY KEY,
	"tokens" bytea NOT NULL,
	"renewsAt" timestamptz NOT NULL,
	"endsAt" timestamptz NOT NULL
);
--> statement-breakpoint
CREATE TABLE "efactura"."strangers" (
	"environment" text,
	"message" text,
	"invoice" text NOT NULL,
	CONSTRAINT "strangers_pkey" PRIMARY KEY("environment","message")
);
--> statement-breakpoint
CREATE TABLE "efactura"."uploads" (
	"environment" text,
	"document" uuid,
	"sentAt" timestamptz NOT NULL,
	"number" text,
	CONSTRAINT "uploads_pkey" PRIMARY KEY("environment","document")
);
