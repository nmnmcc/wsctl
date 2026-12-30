-- Until now only files were told of in which something was found.
UPDATE "activities" SET "activity" = "activity" - 'what'
  || jsonb_build_object('scan', jsonb_build_object('_tag', 'Found', 'what', "activity" -> 'what'))
WHERE "activity" ->> '_tag' = 'FileHeld';
--> statement-breakpoint
UPDATE "hook_deliveries" SET "event" = jsonb_set(
  "event" #- '{activity,what}', '{activity,scan}', jsonb_build_object('_tag', 'Found', 'what', "event" #> '{activity,what}')
)
WHERE "event" #>> '{activity,_tag}' = 'FileHeld';
