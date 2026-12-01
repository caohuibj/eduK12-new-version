BEGIN;

-- Read paths check current membership without taking the write guard's row locks.
CREATE FUNCTION huiteacher_has_current_peer_teacher(org_id text, actor_id text)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
  SELECT 1 FROM organization_memberships m
  JOIN organization_persona_grants p ON p.organization_id=m.organization_id AND p.membership_id=m.id
   AND p.persona='TEACHER' AND p.revoked_at IS NULL
  WHERE m.organization_id=org_id AND m.user_id=actor_id
   AND m.valid_from<=statement_timestamp()
   AND (m.valid_until IS NULL OR m.valid_until>statement_timestamp())
 )
$$;

COMMIT;
