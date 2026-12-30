-- The services that tell people from programs are connections, and are set up as such. Whoever asked nobody asks nowhere.
UPDATE "settings" SET "value" = jsonb_build_object(
  'places', CASE WHEN "value" ->> 'kind' = 'none' THEN '[]'::jsonb ELSE "value" -> 'places' END,
  'who', "value" -> 'who'
) WHERE "key" = 'captcha';
