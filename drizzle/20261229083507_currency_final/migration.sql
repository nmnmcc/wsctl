-- Whether amounts of a customer are written down anywhere, which are all in the customer's currency.
CREATE FUNCTION is_currency_final(customer uuid) RETURNS boolean STABLE LANGUAGE sql AS $$
    SELECT EXISTS (SELECT FROM invoices WHERE customer_id = customer) OR EXISTS (SELECT FROM services WHERE customer_id = customer)
        OR EXISTS (SELECT FROM domains WHERE customer_id = customer) OR EXISTS (SELECT FROM orders WHERE customer_id = customer)
        OR EXISTS (SELECT FROM quotes WHERE customer_id = customer) OR EXISTS (SELECT FROM credit_entries WHERE customer_id = customer)
        OR EXISTS (SELECT FROM billables WHERE customer_id = customer) OR EXISTS (SELECT FROM transactions WHERE customer_id = customer)
$$;
--> statement-breakpoint
DROP TRIGGER change_currency ON customers;
--> statement-breakpoint
DROP FUNCTION change_currency();
--> statement-breakpoint
CREATE TRIGGER change_currency BEFORE UPDATE OF currency ON customers FOR EACH ROW
    WHEN (NEW.currency <> OLD.currency AND is_currency_final(NEW.id))
    EXECUTE FUNCTION refuse('customers_currency_final', 'the currency of a customer with orders, invoices or credit cannot change');
