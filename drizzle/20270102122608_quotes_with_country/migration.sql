-- A quote for somebody without an account says where they are. Without that it was taxed as if they were where the company is.
UPDATE "quotes" SET "prospect" = jsonb_set("prospect", '{address}', jsonb_build_object('area', '', 'country', coalesce(
    (SELECT "value" #>> '{companyAddress,country}' FROM "settings" WHERE "key" = 'settings'),
    'US'
)))
WHERE jsonb_typeof("prospect" -> 'address') = 'null';
