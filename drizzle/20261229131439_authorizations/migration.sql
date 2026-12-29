-- Whoever is signed in elsewhere stays so. The application asks for them anew once it wants to know something.
DELETE FROM "access_tokens";--> statement-breakpoint
CREATE TABLE "authorizations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"code" bytea NOT NULL UNIQUE,
	"application_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"scopes" jsonb NOT NULL,
	"return_address" text NOT NULL,
	"nonce" text,
	"challenge" text,
	"signed_in_at" timestamptz NOT NULL,
	"redeemed_at" timestamptz,
	"renewal" bytea,
	"expires_at" timestamptz NOT NULL,
	CONSTRAINT "authorizations_renewal" CHECK ("renewal" is null or "redeemed_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "access_tokens" DROP CONSTRAINT "access_tokens_consent";--> statement-breakpoint
DROP TABLE "authorization_codes";--> statement-breakpoint
ALTER TABLE "access_tokens" ADD COLUMN "authorization_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "sign_out_addresses" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "keeps_secret" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "groups" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "sign_out_addresses" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "keeps_secret" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "groups" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "access_tokens" DROP COLUMN "application_id";--> statement-breakpoint
ALTER TABLE "access_tokens" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "access_tokens" DROP COLUMN "scopes";--> statement-breakpoint
CREATE INDEX "access_tokens_authorization_id_index" ON "access_tokens" ("authorization_id");--> statement-breakpoint
CREATE INDEX "authorizations_application_id_user_id_index" ON "authorizations" ("application_id","user_id");--> statement-breakpoint
CREATE INDEX "authorizations_expires_at_index" ON "authorizations" ("expires_at");--> statement-breakpoint
ALTER TABLE "access_tokens" ADD CONSTRAINT "access_tokens_authorization_id_authorizations_id_fkey" FOREIGN KEY ("authorization_id") REFERENCES "authorizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "authorizations" ADD CONSTRAINT "authorizations_consent" FOREIGN KEY ("application_id","user_id") REFERENCES "consents"("application_id","user_id") ON DELETE CASCADE;--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON authorizations
    FOR EACH STATEMENT EXECUTE FUNCTION note_change();
