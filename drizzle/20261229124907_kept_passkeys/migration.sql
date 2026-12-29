ALTER TABLE "passkeys" ADD COLUMN "is_kept" boolean;--> statement-breakpoint
UPDATE "passkeys" SET "is_kept" = "is_verified";--> statement-breakpoint
ALTER TABLE "passkeys" ALTER COLUMN "is_kept" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "passkeys" ADD COLUMN "is_alone" boolean GENERATED ALWAYS AS (is_verified and is_kept) STORED NOT NULL;--> statement-breakpoint
-- Someone can always manage the staff, with a password or with a passkey that is enough alone. Whoever is to leave does not
-- count. While the staff need a service to get in, there is also an emergency account for the day on which it does not
-- answer: one that gets in without it and shows two things for that, as nobody else looks who comes that way.
CREATE OR REPLACE FUNCTION keep_full_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock('admins'::regclass::oid::bigint);
    IF NOT EXISTS (
        SELECT FROM admins a JOIN roles r ON r.id = a.role_id
        WHERE NOT a.disabled AND a.leaves_at IS NULL AND r.permissions ? 'all'
            AND (a.password_hash IS NOT NULL OR EXISTS (SELECT FROM passkeys p WHERE p.admin_id = a.id AND p.is_alone))
    ) THEN
        PERFORM violates('admins_full_access', 'at least one administrator must keep full access');
    END IF;
    IF EXISTS (SELECT FROM identity_providers s WHERE s.enabled AND s.demanded) AND NOT EXISTS (
        SELECT FROM admins a JOIN roles r ON r.id = a.role_id
        WHERE a.is_emergency AND NOT a.disabled AND a.leaves_at IS NULL AND r.permissions ? 'all'
            AND (EXISTS (SELECT FROM passkeys p WHERE p.admin_id = a.id AND p.is_alone)
                OR (a.password_hash IS NOT NULL
                    AND (a.totp_secret IS NOT NULL OR EXISTS (SELECT FROM passkeys p WHERE p.admin_id = a.id))))
    ) THEN
        PERFORM violates('admins_emergency_account', 'an emergency account must get in without the service');
    END IF;
    RETURN NULL;
END $$;--> statement-breakpoint
DROP TRIGGER full_access ON passkeys;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER full_access AFTER DELETE OR UPDATE OF is_verified, is_kept ON passkeys DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (OLD.admin_id IS NOT NULL) EXECUTE FUNCTION keep_full_admin();
