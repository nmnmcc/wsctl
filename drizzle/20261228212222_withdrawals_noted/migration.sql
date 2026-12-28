CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON contract_withdrawals FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON contract_refunds FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
-- Of what was ordered before, nobody knows more than that it runs since its order was accepted.
ALTER TABLE services DISABLE TRIGGER USER;--> statement-breakpoint
UPDATE services SET ordered = ordered || '{"withdrawable": "throughout"}' WHERE ordered IS NOT NULL;--> statement-breakpoint
UPDATE services s SET begun_on = coalesce(o.accepted_at, o.created_at)::date FROM orders o
    WHERE o.id = s.order_id AND s.status NOT IN ('pending', 'cancelled', 'fraud');--> statement-breakpoint
ALTER TABLE services ENABLE TRIGGER USER;
