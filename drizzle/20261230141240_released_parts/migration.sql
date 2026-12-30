-- An answer names the parts of the copy that goes with it, and for how many days that can be loaded.
UPDATE "data_requests"
SET "answer" = ("answer" - 'withNotes') || jsonb_build_object(
  'parts', CASE WHEN "answer" ->> 'withNotes' = 'true'
    THEN '["profile", "orders", "services", "domains", "billing", "support", "projects", "mails", "activity", "notes"]'::jsonb
    ELSE '[]'::jsonb END,
  'days', 30
)
WHERE "answer" ? 'withNotes';
