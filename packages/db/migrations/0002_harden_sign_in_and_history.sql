-- Fixes from the stage 1a review.

-- Every try at a code, so guessing across many phone numbers from one place is limited.
create table sign_in_tries (
  id          uuid primary key default uuidv7(),
  ip_hash     bytea not null,
  created_at  timestamptz not null default now()
);
create index sign_in_tries_ip on sign_in_tries (ip_hash, created_at desc);
create index sign_in_tries_created on sign_in_tries (created_at);
grant select, insert, delete on sign_in_tries to vento_app;

-- An ended role stays ended, and ends now, never in the past.
create function role_ends_once() returns trigger language plpgsql as $$
begin
  if new.ended_at is distinct from old.ended_at
     and (old.ended_at is not null or new.ended_at is distinct from now()) then
    raise exception 'a role can only be ended once, now' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger estate_roles_end_once before update on estate_roles
  for each row execute function role_ends_once();

-- The server can't choose the time of a role or an audit entry.
revoke insert on estate_roles, audit_log from vento_app, vento_platform;
grant insert (estate_id, person_id, role) on estate_roles to vento_app, vento_platform;
grant insert (estate_id, actor_kind, actor_id, action, target_id, details) on audit_log
  to vento_app, vento_platform;

-- Restrictive policies are added to the others with AND, so these can only narrow access.
create policy app_acts_as_people on audit_log as restrictive for insert to vento_app
  with check (actor_kind = 'person');
create policy app_never_makes_principals on estate_roles as restrictive for insert to vento_app
  with check (role <> 'principal');
