-- The log keeps what a field said as a value, which everybody reads in their own language. What is there as words already
-- stays the words that it is.
UPDATE activities SET activity = jsonb_set(activity, '{changes}', (
  SELECT jsonb_agg(
    change
      || CASE WHEN jsonb_typeof(change -> 'from') = 'string'
        THEN jsonb_build_object('from', jsonb_build_object('_tag', 'Text', 'text', change -> 'from')) ELSE '{}' END
      || CASE WHEN jsonb_typeof(change -> 'to') = 'string'
        THEN jsonb_build_object('to', jsonb_build_object('_tag', 'Text', 'text', change -> 'to')) ELSE '{}' END
    ORDER BY place)
  FROM jsonb_array_elements(activity -> 'changes') WITH ORDINALITY AS each (change, place)
))
WHERE activity ->> '_tag' IN ('DomainEdited', 'ProfileChanged', 'ProjectEdited', 'ServiceEdited', 'TicketEdited')
  AND jsonb_array_length(coalesce(activity -> 'changes', '[]')) > 0;--> statement-breakpoint
-- Which fields of a profile were changed stood there by their names alone.
UPDATE activities SET activity = (activity - 'parts') || jsonb_build_object('changes', (
  SELECT jsonb_agg(jsonb_build_object('field', part, 'from', NULL, 'to', NULL) ORDER BY place)
  FROM jsonb_array_elements(activity -> 'parts') WITH ORDINALITY AS each (part, place)
))
WHERE activity ->> '_tag' = 'ProfileChanged' AND jsonb_array_length(coalesce(activity -> 'parts', '[]')) > 0;
