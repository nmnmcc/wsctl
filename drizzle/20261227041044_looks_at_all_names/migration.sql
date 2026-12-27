-- Whoever has names looked at again has those of the domains looked at too, so what is counted are names.
UPDATE activities SET activity = (activity - 'services') || jsonb_build_object('names', activity -> 'services')
WHERE activity ->> '_tag' = 'HostedLooksOrdered';
