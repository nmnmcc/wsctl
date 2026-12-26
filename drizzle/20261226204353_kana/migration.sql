-- Whoever looks for a name may write it in hiragana or in katakana, so texts are compared in one of the two. The signs of a
-- voiced sound stand apart from their letters by then, and stay.
CREATE OR REPLACE FUNCTION folded(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    RETURN translate(
        lower(regexp_replace(normalize(value, NFKD), '[\u0300-\u036f]', '', 'g') COLLATE pg_c_utf8),
        'ぁあぃいぅうぇえぉおかきくけこさしすせそたちっつてとなにぬねのはひふへほまみむめもゃやゅゆょよらりるれろゎわゐゑをんゕゖ',
        'ァアィイゥウェエォオカキクケコサシスセソタチッツテトナニヌネノハヒフヘホマミムメモャヤュユョヨラリルレロヮワヰヱヲンヵヶ'
    );
--> statement-breakpoint
-- The indexes hold what the function gave before.
DO $$
DECLARE
    index regclass;
BEGIN
    FOR index IN SELECT indexrelid FROM pg_index WHERE pg_get_indexdef(indexrelid) LIKE '%folded(%' LOOP
        EXECUTE format('REINDEX INDEX %s', index);
    END LOOP;
END $$;
