-- Says which ID it is that does not exist, in the words that PostgreSQL has for a foreign key.
CREATE OR REPLACE FUNCTION refer_in_conditions() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    named text[];
    gone text;
BEGIN
    FOR i IN 0 .. TG_NARGS - 2 BY 2 LOOP
        named := ARRAY(SELECT DISTINCT id #>> '{}'
            FROM jsonb_path_query(NEW.conditions, format('$.**.%I[*]', TG_ARGV[i])::jsonpath) id);
        EXECUTE format('SELECT FROM %I WHERE id::text = ANY ($1) FOR KEY SHARE', TG_ARGV[i + 1]) USING named;
        EXECUTE format('SELECT min(id) FROM unnest($1) id WHERE id NOT IN (SELECT id::text FROM %I)', TG_ARGV[i + 1])
            INTO gone USING named;
        IF gone IS NOT NULL THEN
            RAISE EXCEPTION 'a condition names one of the % that does not exist', TG_ARGV[i]
                USING ERRCODE = 'foreign_key_violation',
                    DETAIL = format('Key (%s)=(%s) is not present in table "%s".', TG_ARGV[i], gone, TG_ARGV[i + 1]);
        END IF;
    END LOOP;
    RETURN NULL;
END $$;
