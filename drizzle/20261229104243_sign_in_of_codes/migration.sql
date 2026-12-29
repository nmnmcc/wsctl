-- A code is good for two minutes, and nobody knows of the old ones when they signed in.
DELETE FROM "authorization_codes";--> statement-breakpoint
ALTER TABLE "authorization_codes" ADD COLUMN "signed_in_at" timestamptz NOT NULL;