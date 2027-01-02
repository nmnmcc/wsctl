ALTER TABLE "referrals" ADD COLUMN "domain_id" uuid;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_domain_id_unique" UNIQUE("domain_id");--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_domain_id_domains_id_fkey" FOREIGN KEY ("domain_id") REFERENCES "domains"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_one" CHECK (num_nonnulls("service_id", "domain_id") <= 1);--> statement-breakpoint
-- The same as before, for domains as well.
CREATE OR REPLACE FUNCTION value_commission() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    brought referrals;
    rest    bigint;
BEGIN
    SELECT * INTO brought FROM referrals WHERE id = NEW.referral_id;
    IF NEW.matures_on IS NULL THEN
        NEW.amount := 0;
    ELSIF num_nonnulls(brought.service_id, brought.domain_id) = 1 THEN
        SELECT coalesce(sum(amount - credited), 0) INTO rest FROM invoice_items
            WHERE invoice_id = NEW.invoice_id AND standing = 'billed'
                AND (service_id = brought.service_id OR domain_id = brought.domain_id);
        NEW.amount := CASE WHEN rest <= 0 THEN 0
            ELSE least(NEW.earned, round(NEW.earned::numeric * rest / coalesce(NEW.price, rest))) END;
    ELSIF TG_OP = 'UPDATE' THEN
        -- What was brought was erased with its customer, and its lines have forgotten it. What was earned with it stays.
        NEW.amount := OLD.amount;
    END IF;
    RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION revalue_commissions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE commissions SET amount = commissions.amount FROM referrals
        WHERE commissions.invoice_id = NEW.invoice_id AND referrals.id = commissions.referral_id
            AND (referrals.service_id = NEW.service_id OR referrals.domain_id = NEW.domain_id);
    RETURN NULL;
END $$;
--> statement-breakpoint
DROP TRIGGER revalue ON invoice_items;
--> statement-breakpoint
CREATE TRIGGER revalue AFTER UPDATE OF amount, credited, standing ON invoice_items FOR EACH ROW
    WHEN (NEW.service_id IS NOT NULL OR NEW.domain_id IS NOT NULL) EXECUTE FUNCTION revalue_commissions();
