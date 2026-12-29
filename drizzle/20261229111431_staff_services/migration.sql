CREATE TYPE "realm" AS ENUM('customer', 'staff');--> statement-breakpoint
CREATE TABLE "identity_provider_rules" (
	"provider_id" uuid,
	"position" integer,
	"group" text NOT NULL,
	"role_id" uuid NOT NULL,
	CONSTRAINT "identity_provider_rules_pkey" PRIMARY KEY("provider_id","position"),
	CONSTRAINT "identity_provider_rules_provider_id_group_unique" UNIQUE("provider_id","group")
);
--> statement-breakpoint
ALTER TABLE "identities" DROP CONSTRAINT "identities_provider_id_identity_providers_id_fkey";--> statement-breakpoint
ALTER TABLE "identities" ADD COLUMN "admin_id" uuid;--> statement-breakpoint
ALTER TABLE "identities" ADD COLUMN "realm" "realm" GENERATED ALWAYS AS (case when admin_id is null then 'customer'::realm else 'staff'::realm end) STORED;--> statement-breakpoint
-- Until now they were all for customers.
ALTER TABLE "identity_providers" ADD COLUMN "realm" "realm" DEFAULT 'customer' NOT NULL;--> statement-breakpoint
ALTER TABLE "identity_providers" ALTER COLUMN "realm" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "identity_providers" ADD COLUMN "claim" text;--> statement-breakpoint
ALTER TABLE "identity_providers" ADD COLUMN "demanded" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "identity_providers" ADD COLUMN "second_step" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "provider_id" uuid;--> statement-breakpoint
ALTER TABLE "sign_ins" ADD COLUMN "provider_id" uuid;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "is_emergency" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "identities" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "identity_providers" ADD CONSTRAINT "identity_providers_realm" UNIQUE("id","realm");--> statement-breakpoint
ALTER TABLE "identities" DROP CONSTRAINT "identities_one_each";--> statement-breakpoint
ALTER TABLE "identities" ADD CONSTRAINT "identities_one_each" UNIQUE NULLS NOT DISTINCT("provider_id","admin_id","user_id");--> statement-breakpoint
CREATE INDEX "identities_admin_id_index" ON "identities" ("admin_id");--> statement-breakpoint
CREATE INDEX "identity_provider_rules_role_id_index" ON "identity_provider_rules" ("role_id");--> statement-breakpoint
ALTER TABLE "identities" ADD CONSTRAINT "identities_admin_id_admins_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "identities" ADD CONSTRAINT "identities_provider_id_realm_identity_providers_id_realm_fkey" FOREIGN KEY ("provider_id","realm") REFERENCES "identity_providers"("id","realm") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "identity_provider_rules" ADD CONSTRAINT "identity_provider_rules_provider_id_identity_providers_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "identity_providers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "identity_provider_rules" ADD CONSTRAINT "identity_provider_rules_role_id_roles_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id");--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_provider_id_identity_providers_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "identity_providers"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "sign_ins" ADD CONSTRAINT "sign_ins_provider_id_identity_providers_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "identity_providers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "identities" ADD CONSTRAINT "identities_subject" CHECK (num_nonnulls("admin_id", "user_id") = 1);--> statement-breakpoint
ALTER TABLE "identity_providers" ADD CONSTRAINT "identity_providers_staff" CHECK (case when "realm" = 'staff' then "claim" is not null and "kind" <> 'github' else "claim" is null and not "demanded" and "second_step" end);--> statement-breakpoint
-- Nobody knows of which service these are. They begin again.
DELETE FROM "sign_ins" WHERE "shown" = 'service';--> statement-breakpoint
ALTER TABLE "sign_ins" ADD CONSTRAINT "sign_ins_service" CHECK (("shown"::text is not distinct from 'service') = ("provider_id" is not null));--> statement-breakpoint
ALTER TABLE "identity_providers" DROP CONSTRAINT "identity_providers_issuer", ADD CONSTRAINT "identity_providers_issuer" CHECK ("issuer" is not null or not ("kind" = 'oidc' or ("kind" = 'microsoft' and "realm" = 'staff')));--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "identity_provider_rules" FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
-- What an administrator may see depends on the service from which they came.
DROP TRIGGER note_change ON sessions;--> statement-breakpoint
CREATE TRIGGER note_change AFTER DELETE OR UPDATE OF admin_id, user_id, customer_id, looks_as_id, provider_id OR TRUNCATE ON sessions
    FOR EACH STATEMENT EXECUTE FUNCTION note_change();--> statement-breakpoint
-- Someone can always manage the staff, with a password or with a passkey that is enough alone. Whoever is to leave does not
-- count. While the staff need a service to get in, there is also an emergency account for the day on which it does not
-- answer: one that gets in without it and shows two things for that, as nobody else looks who comes that way.
CREATE OR REPLACE FUNCTION keep_full_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock('admins'::regclass::oid::bigint);
    IF NOT EXISTS (
        SELECT FROM admins a JOIN roles r ON r.id = a.role_id
        WHERE NOT a.disabled AND a.leaves_at IS NULL AND r.permissions ? 'all'
            AND (a.password_hash IS NOT NULL OR EXISTS (SELECT FROM passkeys p WHERE p.admin_id = a.id AND p.is_verified))
    ) THEN
        PERFORM violates('admins_full_access', 'at least one administrator must keep full access');
    END IF;
    IF EXISTS (SELECT FROM identity_providers s WHERE s.enabled AND s.demanded) AND NOT EXISTS (
        SELECT FROM admins a JOIN roles r ON r.id = a.role_id
        WHERE a.is_emergency AND NOT a.disabled AND a.leaves_at IS NULL AND r.permissions ? 'all'
            AND (EXISTS (SELECT FROM passkeys p WHERE p.admin_id = a.id AND p.is_verified)
                OR (a.password_hash IS NOT NULL
                    AND (a.totp_secret IS NOT NULL OR EXISTS (SELECT FROM passkeys p WHERE p.admin_id = a.id))))
    ) THEN
        PERFORM violates('admins_emergency_account', 'an emergency account must get in without the service');
    END IF;
    RETURN NULL;
END $$;--> statement-breakpoint
DROP TRIGGER full_access ON passkeys;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER full_access AFTER DELETE OR UPDATE OF is_verified ON passkeys DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (OLD.admin_id IS NOT NULL) EXECUTE FUNCTION keep_full_admin();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER full_access AFTER INSERT OR UPDATE ON identity_providers DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (NEW.enabled AND NEW.demanded) EXECUTE FUNCTION keep_full_admin();
