DROP INDEX "transactions_struck_once";--> statement-breakpoint
-- What puts money back into the books names the entry that it undoes, as
-- several can have taken parts of one payment.
ALTER TABLE "transactions" DISABLE TRIGGER "change";--> statement-breakpoint
UPDATE "transactions" SET "restore_of" = (
  SELECT "strike"."id" FROM "transactions" AS "strike"
    WHERE "strike"."strike_of" = "transactions"."restore_of" AND "strike"."id" < "transactions"."id"
    ORDER BY "strike"."id" DESC LIMIT 1
) WHERE "restore_of" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ENABLE TRIGGER "change";--> statement-breakpoint
-- A lost dispute can take a part of a payment out of the books. The payment
-- is struck once nothing of it is left, and no more of it can go than that.
CREATE OR REPLACE FUNCTION post_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    about uuid := coalesce(NEW.refund_of, NEW.strike_of);
    moved transactions;
    rest  bigint;
BEGIN
    IF NEW.restore_of IS NOT NULL THEN
        UPDATE transactions SET is_struck = true
            WHERE id = NEW.restore_of AND customer_id = NEW.customer_id AND strike_of IS NOT NULL AND NOT is_struck
                AND amount = -NEW.amount
            RETURNING strike_of INTO about;
        IF about IS NULL THEN
            PERFORM violates('transactions_restored', 'what comes back into the books was taken out of them');
        END IF;
        UPDATE transactions SET is_struck = false WHERE id = about;
        RETURN NULL;
    END IF;
    IF about IS NULL THEN
        RETURN NULL;
    END IF;
    SELECT * INTO moved FROM transactions WHERE id = about;
    IF moved.customer_id <> NEW.customer_id OR num_nonnulls(moved.refund_of, moved.strike_of, moved.restore_of) > 0
        OR (NEW.refund_of IS NOT NULL AND moved.amount < 0) THEN
        PERFORM violates('transactions_refund_of', 'what goes back is of a payment of the same customer');
    END IF;
    SELECT moved.amount + sum(amount) INTO rest FROM transactions
        WHERE refund_of = about OR (strike_of = about AND NOT is_struck);
    IF rest * sign(moved.amount) < 0 THEN
        PERFORM violates('transactions_refund_limit', 'no more can be refunded than was paid');
    END IF;
    IF NEW.strike_of IS NOT NULL AND rest = 0 THEN
        UPDATE transactions SET is_struck = true WHERE id = about;
    END IF;
    RETURN NULL;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    about  uuid;
    family uuid[];
    whole  bigint;
    least  bigint;
    shared bigint;
    credit bigint;
BEGIN
    SELECT coalesce(entry.refund_of, entry.strike_of, undone.strike_of, entry.id) INTO about
        FROM transactions AS entry LEFT JOIN transactions AS undone ON undone.id = entry.restore_of
        WHERE entry.id = (CASE TG_TABLE_NAME WHEN 'transactions' THEN to_jsonb(NEW) ->> 'id' ELSE to_jsonb(NEW) ->> 'transaction_id' END)::uuid;
    IF about IS NULL THEN
        RETURN NULL;
    END IF;
    SELECT array_agg(id), sum(amount) INTO family, whole FROM transactions
        WHERE about IN (id, refund_of, strike_of)
            OR restore_of = ANY (ARRAY(SELECT id FROM transactions WHERE strike_of = about));
    SELECT coalesce(min(amount), 0), coalesce(sum(amount), 0) INTO least, shared
        FROM (SELECT sum(amount) AS amount FROM allocations WHERE transaction_id = ANY (family) GROUP BY invoice_id) AS shares;
    SELECT coalesce(sum(amount), 0) INTO credit FROM credit_entries WHERE transaction_id = ANY (family);
    IF least < 0 OR shared > greatest(whole, 0) OR credit NOT IN (0, whole - shared) THEN
        PERFORM violates('transactions_allocated', format('what became of transaction %s is not what it was', about));
    END IF;
    RETURN NULL;
END $$;
