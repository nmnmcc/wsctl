-- The log knows colleagues by more than their names, and the step or the entry that something was done with. Of one who
-- is not there any more, or not under that name, only the name is known.
CREATE FUNCTION pg_temp.colleague(entry uuid, called jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN jsonb_typeof(called) = 'string' THEN jsonb_build_object(
    '_tag', 'Colleague',
    'id', coalesce((SELECT "id" FROM "admins" WHERE "name" = called #>> '{}' ORDER BY "id" LIMIT 1), entry),
    'name', called
  ) ELSE called END
$$;
--> statement-breakpoint
UPDATE "activities" SET "activity" = "activity" || jsonb_build_object(
  'from', pg_temp.colleague("id", "activity" -> 'from'),
  'to', pg_temp.colleague("id", "activity" -> 'to')
) WHERE "activity" ->> '_tag' IN ('WorkAssigned', 'TodoHanded');
--> statement-breakpoint
UPDATE "activities" SET "activity" = "activity" || jsonb_build_object(
  'entryId', coalesce("activity" #>> '{about,id}', "id"::text)
) WHERE "activity" ->> '_tag' = 'WorkAssigned';
--> statement-breakpoint
UPDATE "activities" SET "activity" = "activity" || jsonb_build_object('stepId', coalesce(
  (SELECT "id" FROM "todo_steps" WHERE "todo_id"::text = "activity" ->> 'todoId' AND "title" = "activity" ->> 'step' LIMIT 1),
  "id"
)) WHERE "activity" ->> '_tag' IN ('TodoStepDone', 'TodoStepReopened');
--> statement-breakpoint
UPDATE "activities" SET "activity" = jsonb_set("activity", '{changes}', (
  SELECT jsonb_agg(CASE WHEN change ->> 'field' = 'assignee' THEN change || jsonb_build_object(
    'from', pg_temp.colleague("id", change #> '{from,text}'),
    'to', pg_temp.colleague("id", change #> '{to,text}')
  ) ELSE change END ORDER BY place)
  FROM jsonb_array_elements("activity" -> 'changes') WITH ORDINALITY AS each(change, place)
)) WHERE "activity" ->> '_tag' = 'TicketEdited' AND "activity" @> '{"changes": [{"field": "assignee"}]}';
