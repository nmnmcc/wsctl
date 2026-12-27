-- There can be several scripts of other makers, each with a switch and with code.
UPDATE "settings" SET "value" = ("value" - 'ownScript') || jsonb_build_object('ownScripts', CASE
	WHEN coalesce("value" #>> '{ownScript,code}', '') = '' THEN '[]'::jsonb
	ELSE jsonb_build_array('{"isOn": true}'::jsonb || ("value" -> 'ownScript'))
END) WHERE "value" ? 'ownScript';--> statement-breakpoint
UPDATE "setting_versions" SET
	"value" = ("value" - 'ownScript') || jsonb_build_object('ownScripts', CASE
		WHEN coalesce("value" #>> '{ownScript,code}', '') = '' THEN '[]'::jsonb
		ELSE jsonb_build_array('{"isOn": true}'::jsonb || ("value" -> 'ownScript'))
	END),
	"rules" = array_replace("rules", 'ownScript', 'ownScripts')
WHERE "value" ? 'ownScript';--> statement-breakpoint
UPDATE "setting_drafts" SET "rule" = 'ownScripts', "value" = CASE
	WHEN coalesce("value" ->> 'code', '') = '' THEN '[]'::jsonb
	ELSE jsonb_build_array('{"isOn": true}'::jsonb || "value")
END WHERE "rule" = 'ownScript';
