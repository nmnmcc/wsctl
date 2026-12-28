-- The words of the operator are a rule like the others now. The versions of before did not have them, and would take them
-- away if they held again, so they have those that hold.
UPDATE "setting_versions" SET "value" = "value" || jsonb_build_object(
  'ownWords',
  coalesce((SELECT "value" -> 'ownWords' FROM "settings" WHERE "key" = 'settings'), '{}'::jsonb)
);
