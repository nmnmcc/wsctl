-- Each thing that is done to a service is an event of its own.
CREATE TEMPORARY TABLE done_as (action text PRIMARY KEY, event text NOT NULL);--> statement-breakpoint
INSERT INTO done_as VALUES
  ('create', 'ServiceSetUp'),
  ('suspend', 'ServiceSuspended'),
  ('unsuspend', 'ServiceUnsuspended'),
  ('terminate', 'ServiceTerminated'),
  ('change', 'ServiceChanged'),
  ('password', 'ServicePasswordChanged'),
  ('login', 'PanelEntered'),
  ('changeUser', 'ServiceUserChanged'),
  ('start', 'MachineStarted'),
  ('shutdown', 'MachineShutDown'),
  ('reboot', 'MachineRestarted'),
  ('reinstall', 'MachineReinstalled');--> statement-breakpoint
UPDATE "activities" SET "activity" = "activity" - 'action' || jsonb_build_object('_tag', done_as.event)
FROM done_as WHERE "activity" ->> '_tag' = 'ServiceActed' AND "activity" ->> 'action' = done_as.action;--> statement-breakpoint
UPDATE "hooks" SET "events" = "events" - 'ServiceActed' || (SELECT jsonb_agg(event) FROM done_as)
WHERE "events" ? 'ServiceActed';--> statement-breakpoint
DROP TABLE done_as;
