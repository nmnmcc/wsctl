-- A filter that chooses takes several values, each of which is enough.
UPDATE "exports" SET "filters" = (
  SELECT jsonb_agg(
    CASE WHEN filter ->> 'test' = 'is' AND jsonb_typeof(filter -> 'value') = 'string'
      THEN jsonb_set(filter, '{value}', jsonb_build_array(filter -> 'value')) ELSE filter END
    ORDER BY place
  )
  FROM jsonb_array_elements("filters") WITH ORDINALITY AS entry (filter, place)
)
WHERE "filters" @? '$[*] ? (@.test == "is")';
