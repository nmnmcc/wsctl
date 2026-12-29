CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON ticket_mergers
    FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON ticket_merger_records
    FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
-- Every column that says to which ticket a row belongs: the ID of the ticket
-- itself, what refers to that, and what refers to such a column in turn.
CREATE FUNCTION ticket_columns() RETURNS TABLE (holder regclass, named name, depth integer) LANGUAGE sql STABLE AS $$
    WITH RECURSIVE links AS (
        SELECT c.conrelid AS holder, a.attname AS named, c.confrelid AS target, b.attname AS there
            FROM pg_constraint c
            CROSS JOIN LATERAL unnest(c.conkey, c.confkey) AS pair (one, other)
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = pair.one
            JOIN pg_attribute b ON b.attrelid = c.confrelid AND b.attnum = pair.other
            WHERE c.contype = 'f'
    ), found AS (
        SELECT 'tickets'::regclass::oid AS holder, 'id'::name AS named, 0 AS depth
        UNION
        SELECT links.holder, links.named, found.depth + 1
            FROM links JOIN found ON links.target = found.holder AND links.there = found.named
    )
    SELECT found.holder::regclass, found.named, max(found.depth) FROM found GROUP BY found.holder, found.named
$$;
--> statement-breakpoint
-- What tells a row `t` of a table from the others of its ticket, as the text of
-- an expression: its primary key without the ticket, or else what is unique
-- there, or all that it says.
CREATE FUNCTION key_in_ticket(relation regclass, named name) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT coalesce(
        (SELECT 'jsonb_build_object(' || coalesce(string_agg(format('%1$L, t.%1$I', a.attname), ', ' ORDER BY a.attnum)
                FILTER (WHERE a.attname <> named), '') || ')'
            FROM (SELECT c.conkey FROM pg_constraint c WHERE c.conrelid = relation AND c.contype IN ('p', 'u')
                ORDER BY c.contype, c.conname LIMIT 1) AS k
            JOIN pg_attribute a ON a.attrelid = relation AND a.attnum = ANY (k.conkey)
            HAVING count(*) > 0),
        format('(to_jsonb(t) - %L)', named))
$$;
--> statement-breakpoint
-- All that belongs to a ticket, and what it says besides that.
CREATE FUNCTION ticket_rows(ticket uuid) RETURNS TABLE (holder text, key jsonb, said jsonb) LANGUAGE plpgsql STABLE AS $$
DECLARE
    place record;
BEGIN
    FOR place IN SELECT * FROM ticket_columns() LOOP
        RETURN QUERY EXECUTE format('SELECT %1$L::text, %2$s, to_jsonb(t) - %3$L FROM %4$s AS t WHERE t.%3$I = $1',
            place.holder::text, key_in_ticket(place.holder, place.named), place.named, place.holder) USING ticket;
    END LOOP;
END $$;
--> statement-breakpoint
-- Writes down what belongs to two tickets before one of them takes in the other.
CREATE FUNCTION begin_ticket_merger(merger uuid) RETURNS void LANGUAGE sql AS $$
    INSERT INTO ticket_merger_records (merger_id, holder, key, is_own, was)
        SELECT m.id, r.holder, r.key, false, r.said FROM ticket_mergers m, ticket_rows(m.id) AS r
            WHERE m.id = merger AND r.holder <> 'tickets'
        UNION ALL
        SELECT m.id, r.holder, r.key, true, r.said FROM ticket_mergers m, ticket_rows(m.remaining_id) AS r
            WHERE m.id = merger
$$;
--> statement-breakpoint
-- Keeps of that only what is different since: what a row said that says
-- something else now, and all of a row that is not in the ticket that stays.
CREATE FUNCTION end_ticket_merger(merger uuid) RETURNS void LANGUAGE sql AS $$
    WITH present AS MATERIALIZED (
        SELECT r.* FROM ticket_mergers m, ticket_rows(m.remaining_id) AS r WHERE m.id = merger
    ), noted AS (
        SELECT r.holder, r.key, r.is_own, r.was, present.said
            FROM ticket_merger_records r JOIN present ON present.holder = r.holder AND present.key = r.key
            -- Where both had one, the one that is there is that of the ticket that stays.
            WHERE r.merger_id = merger AND (r.is_own OR NOT EXISTS (SELECT FROM ticket_merger_records own
                WHERE own.merger_id = merger AND own.is_own AND own.holder = r.holder AND own.key = r.key))
    ), changed AS (
        SELECT noted.holder, noted.key, noted.is_own,
            coalesce(jsonb_object_agg(each.name, noted.was -> each.name) FILTER (WHERE each.name IS NOT NULL), '{}') AS was,
            coalesce(jsonb_object_agg(each.name, noted.said -> each.name) FILTER (WHERE each.name IS NOT NULL), '{}') AS became
            FROM noted LEFT JOIN LATERAL (SELECT name FROM jsonb_object_keys(noted.was) AS name
                WHERE noted.was -> name IS DISTINCT FROM noted.said -> name) AS each ON true
            GROUP BY noted.holder, noted.key, noted.is_own
    ), same AS (
        DELETE FROM ticket_merger_records r USING changed c
            WHERE r.merger_id = merger AND r.is_own AND c.is_own AND r.holder = c.holder AND r.key = c.key AND c.became = '{}'
    )
    UPDATE ticket_merger_records r SET was = c.was, became = c.became FROM changed c
        WHERE r.merger_id = merger AND r.is_own = c.is_own AND r.holder = c.holder AND r.key = c.key
            AND NOT (c.is_own AND c.became = '{}')
$$;
--> statement-breakpoint
-- What a row says with that taken back which something has changed. Where it was
-- changed again since, that counts, and of a list goes only what was added.
CREATE FUNCTION said_before(says jsonb, was jsonb, became jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT says || coalesce(jsonb_object_agg(name, CASE
        WHEN says -> name = became -> name THEN was -> name
        WHEN jsonb_typeof(says -> name) = 'array' AND jsonb_typeof(became -> name) = 'array' THEN (
            SELECT coalesce(jsonb_agg(each.item ORDER BY each.place), '[]')
                FROM jsonb_array_elements(says -> name) WITH ORDINALITY AS each (item, place)
                WHERE NOT (became -> name) @> jsonb_build_array(each.item) OR (was -> name) @> jsonb_build_array(each.item))
        ELSE says -> name END), '{}')
        FROM jsonb_object_keys(became) AS name
$$;
--> statement-breakpoint
-- Has a row of one ticket belong to another one, or stay, and say again what it
-- said before. If that names something that is gone since, it says what it says.
CREATE FUNCTION say_again(relation regclass, named name, one uuid, other uuid, which jsonb, was jsonb, became jsonb)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    names text;
BEGIN
    SELECT string_agg(format('%I', a.attname), ', ' ORDER BY a.attnum) INTO names FROM pg_attribute a
        WHERE a.attrelid = relation AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
            AND (a.attname = named OR became ? a.attname::text);
    EXECUTE format('UPDATE %1$s AS t SET (%2$s) = (SELECT %2$s FROM jsonb_populate_record(NULL::%1$s,
            said_before(to_jsonb(t), $1, $2) || jsonb_build_object(%3$L, $3))) WHERE t.%3$I = $4 AND %4$s = $5',
        relation, names, named, key_in_ticket(relation, named)) USING was, became, other, one, which;
EXCEPTION WHEN foreign_key_violation THEN
    IF became <> '{}' THEN
        PERFORM say_again(relation, named, one, other, which, '{}', '{}');
    END IF;
END $$;
--> statement-breakpoint
-- Has what a later merger of the same ticket found follow, as that found what an
-- earlier one had left, which is taken back now.
CREATE FUNCTION hand_on(earlier ticket_mergers, relation text, which jsonb, was jsonb, became jsonb) RETURNS void LANGUAGE sql AS $$
    UPDATE ticket_merger_records r SET was = r.was || found.said
        FROM (
            SELECT next.merger_id, jsonb_object_agg(name, hand_on.was -> name) AS said
                FROM jsonb_object_keys(hand_on.became) AS name
                CROSS JOIN LATERAL (SELECT l.merger_id, l.was
                    FROM ticket_merger_records l JOIN ticket_mergers m ON m.id = l.merger_id
                    WHERE m.remaining_id = (earlier).remaining_id AND m.turn > (earlier).turn
                        AND l.is_own AND l.holder = relation AND l.key = which AND l.became ? name
                    ORDER BY m.turn LIMIT 1) AS next
                WHERE next.was -> name = hand_on.became -> name
                GROUP BY next.merger_id
        ) AS found
        WHERE r.merger_id = found.merger_id AND r.is_own AND r.holder = relation AND r.key = which
$$;
--> statement-breakpoint
-- Makes a ticket of its own again of one that has become a part of another one,
-- wherever that is by now. What was written since stays where it is, and so
-- does what somebody has taken elsewhere.
CREATE FUNCTION part_ticket(merger uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    taken ticket_mergers;
    present tickets;
    place record;
    target uuid;
BEGIN
    SELECT * INTO STRICT taken FROM ticket_mergers WHERE id = merger;
    SELECT t.* INTO STRICT present FROM tickets t JOIN ticket_aliases a ON a.ticket_id = t.id WHERE a.id = merger;
    -- Whatever takes the place of a department or a status is in its row by now.
    INSERT INTO tickets SELECT * FROM jsonb_populate_record(NULL::tickets, taken.former || jsonb_build_object(
        'customer_id', taken.customer_id,
        'contact_id', (SELECT c.id FROM contacts c
            WHERE c.id::text = taken.former ->> 'contact_id' AND c.customer_id = taken.customer_id),
        'service_id', (SELECT s.id FROM services s
            WHERE s.id::text = taken.former ->> 'service_id' AND s.customer_id = taken.customer_id),
        'assignee_id', (SELECT a.id FROM admins a WHERE a.id::text = taken.former ->> 'assignee_id')));

    FOR place IN
        SELECT c.holder, c.named, r.key, r.is_own, r.was, r.became
            FROM ticket_merger_records r JOIN ticket_columns() AS c ON c.holder::text = r.holder
            -- What the ticket that took it in was like is of no use to a third one.
            WHERE r.merger_id = merger AND (NOT r.is_own OR present.id = taken.remaining_id)
            ORDER BY c.depth
    LOOP
        target := CASE WHEN place.is_own THEN present.id ELSE merger END;
        IF place.became IS NULL THEN
            PERFORM put_back(place.holder, place.was || jsonb_build_object(place.named, target));
        ELSE
            -- Since when a ticket is over goes with its status.
            PERFORM say_again(place.holder, place.named, present.id, target, place.key, place.was, CASE
                WHEN place.holder = 'tickets'::regclass AND place.became ->> 'status' <> present.status
                THEN place.became - 'closed_at' ELSE place.became END);

            IF place.is_own THEN
                PERFORM hand_on(taken, place.holder::text, place.key, place.was, place.became);
            END IF;
        END IF;
    END LOOP;
    DELETE FROM ticket_aliases WHERE id = merger;
END $$;
--> statement-breakpoint
CREATE TRIGGER note_change AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON ticket_orders
    FOR EACH STATEMENT EXECUTE FUNCTION note_change();
--> statement-breakpoint
-- When an invoice is charged is nothing that it says.
CREATE OR REPLACE FUNCTION change_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    moving CONSTANT text[] := '{customer_id,status,hold,transfer_until,due_on,charge_on,paid_on,adjusted,paid,credit,gateway,replaced_by_id,reminders_sent,overdue_notices,charges_tried,charge_told,late_fee_added,is_final,payable,awaits_tax_id,started_by,last_failed}'
        || CASE WHEN (OLD.past, NEW.past, OLD.status, NEW.status) = ('open', 'settled', 'unpaid', 'paid') THEN '{past}'::text[] ELSE '{}' END;
BEGIN
    IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN (('draft', 'unpaid'), ('draft', 'cancelled'),
            ('unpaid', 'paid'), ('unpaid', 'cancelled'), ('paid', 'unpaid'), ('paid', 'refunded')) THEN
        PERFORM violates('invoices_transition', format('an invoice that is %s cannot become %s', OLD.status, NEW.status));
    END IF;
    IF OLD.proforma IS NOT NULL AND NEW.proforma IS DISTINCT FROM OLD.proforma THEN
        PERFORM violates('invoices_number_final', 'a proforma keeps its number');
    END IF;
    IF (OLD.is_final OR OLD.status NOT IN ('draft', 'unpaid')) AND to_jsonb(NEW) - moving IS DISTINCT FROM to_jsonb(OLD) - moving THEN
        PERFORM violates('invoices_final', 'what an invoice says cannot change once it is issued');
    END IF;
    RETURN NEW;
END $$;
