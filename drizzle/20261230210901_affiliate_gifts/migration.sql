ALTER TABLE "affiliates" ADD COLUMN "gift" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "affiliates" ADD CONSTRAINT "affiliates_gift" CHECK ("gift" >= 0);--> statement-breakpoint
-- Whether amounts of a customer are written down anywhere, which are all in the customer's currency.
CREATE OR REPLACE FUNCTION is_currency_final(customer uuid) RETURNS boolean STABLE LANGUAGE sql AS $$
    SELECT EXISTS (SELECT FROM invoices WHERE customer_id = customer) OR EXISTS (SELECT FROM services WHERE customer_id = customer)
        OR EXISTS (SELECT FROM domains WHERE customer_id = customer) OR EXISTS (SELECT FROM orders WHERE customer_id = customer)
        OR EXISTS (SELECT FROM quotes WHERE customer_id = customer) OR EXISTS (SELECT FROM credit_entries WHERE customer_id = customer)
        OR EXISTS (SELECT FROM billables WHERE customer_id = customer) OR EXISTS (SELECT FROM transactions WHERE customer_id = customer)
        OR EXISTS (SELECT FROM affiliates WHERE customer_id = customer AND (gift > 0
            OR EXISTS (SELECT FROM commissions WHERE affiliate_id = affiliates.id)
            OR EXISTS (SELECT FROM payouts WHERE affiliate_id = affiliates.id)))
$$;
