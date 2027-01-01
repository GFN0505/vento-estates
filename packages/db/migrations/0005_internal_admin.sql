-- Stage 1b, part 2: our own staff, trials, the electricity switches and blocked phone numbers.

-- The member of staff acting in this transaction. Empty means none, which matches no rows.
create function current_staff_id() returns uuid language sql stable
  return nullif(current_setting('app.staff_id', true), '')::uuid;
create function lagos_today() returns date language sql stable
  return (now() at time zone 'Africa/Lagos')::date;

-- The same as tidyText() in packages/domain: no characters that show as nothing, single spaces,
-- and each accent stored one way. Capitals stay as they are. A test compares the two.
create function tidy_name(name text) returns text language sql immutable
  return normalize(btrim(regexp_replace(regexp_replace(name,
    '[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufff8\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0000-\U000e0fff]',
    '', 'g'),
    '[\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+', ' ', 'g'), ' '), NFC);

-- Our staff -------------------------------------------------------------------
-- None of these tables belongs to an estate, and the API that estates use gets no grant on them.

create table platform_staff (
  id                 uuid primary key default uuidv7(),
  full_name          text not null check (length(full_name) between 1 and 120),
  role               text not null check (role in ('admin', 'operations', 'support', 'finance')),
  version            integer not null default 1,
  invite_hash        bytea unique,
  invite_expires_at  timestamptz,
  -- Who made the live link. Only the trigger below sets it. Empty for the command on our server.
  invited_by         uuid references platform_staff (id),
  credential_id      text unique,
  public_key         bytea,
  counter            bigint,
  created_at         timestamptz not null default now(),
  removed_at         timestamptz,
  constraint platform_staff_whole_invite check (num_nulls(invite_hash, invite_expires_at) in (0, 2)),
  constraint platform_staff_whole_passkey
    check (num_nulls(credential_id, public_key, counter) in (0, 3))
);
grant select on platform_staff to vento_platform;
grant insert (id, full_name, role, invite_hash, invite_expires_at) on platform_staff
  to vento_platform;
grant update (role, version, invite_hash, invite_expires_at, credential_id, public_key, counter,
              removed_at) on platform_staff to vento_platform;

-- Each rule has a constraint name, which the server turns into a clear answer.
create function platform_staff_rules() returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and old.removed_at is not null then
    raise exception 'a removed member of staff can''t change'
      using errcode = 'check_violation', constraint = 'platform_staff_removed';
  end if;
  -- So an admin always remains: whoever removes the others can't remove themselves.
  if tg_op = 'UPDATE' and old.id = current_staff_id()
     and (new.role, new.removed_at, new.invite_hash, new.invite_expires_at, new.credential_id,
          new.public_key)
         is distinct from
         (old.role, old.removed_at, old.invite_hash, old.invite_expires_at, old.credential_id,
          old.public_key) then
    raise exception 'nobody can change their own access'
      using errcode = 'check_violation', constraint = 'platform_staff_not_self';
  end if;
  if new.removed_at is not null then
    new.removed_at := now();
    new.invite_hash := null;
    new.invite_expires_at := null;
    new.credential_id := null;
    new.public_key := null;
    new.counter := null;
  end if;
  if new.invite_hash is null then
    new.invited_by := null;
  elsif tg_op = 'INSERT' or new.invite_hash is distinct from old.invite_hash then
    new.invited_by := current_staff_id();
  end if;
  return new;
end $$;
create trigger platform_staff_rules before insert or update on platform_staff
  for each row execute function platform_staff_rules();

-- A session works only while the staff row still has the passkey that opened it.
create table platform_sessions (
  id             uuid primary key default uuidv7(),
  staff_id       uuid not null references platform_staff (id),
  credential_id  text not null,
  token_hash     bytea not null unique,
  expires_at     timestamptz not null,
  ended_at       timestamptz,
  created_at     timestamptz not null default now()
);
grant select on platform_sessions to vento_platform;
grant insert (staff_id, credential_id, token_hash, expires_at) on platform_sessions
  to vento_platform;
grant update (ended_at) on platform_sessions to vento_platform;
create index platform_sessions_live on platform_sessions (staff_id) where ended_at is null;

-- What must happen with a change to someone's access, in the same transaction.
create function platform_staff_follow_up() returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
declare
  -- Not the first set-up, where there was no passkey before.
  lost_passkey constant boolean :=
    old.credential_id is not null and new.credential_id is distinct from old.credential_id;
  stopped_being_admin constant boolean :=
    old.role = 'admin' and old.removed_at is null
    and (new.role <> 'admin' or new.removed_at is not null);
begin
  -- Ended for good, so setting up the same passkey again can't bring a session back.
  if lost_passkey then
    update platform_sessions set ended_at = now() where staff_id = new.id and ended_at is null;
  end if;
  -- Or a former admin, or whoever has the lost device, could come back through a link made
  -- earlier. A new link for this person belongs to the admin who made it, so it stays.
  if lost_passkey or stopped_being_admin then
    update platform_staff
      set invite_hash = null, invite_expires_at = null, version = version + 1
      where invited_by = new.id;
  end if;
  return null;
end $$;
create trigger platform_staff_follow_up after update on platform_staff
  for each row execute function platform_staff_follow_up();

create table platform_challenges (
  id          uuid primary key default uuidv7(),
  purpose     text not null check (purpose in ('sign_in', 'set_up')),
  staff_id    uuid references platform_staff (id),
  challenge   text not null,
  ip_hash     bytea not null,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now(),
  check ((purpose = 'set_up') = (staff_id is not null))
);
create index platform_challenges_ip on platform_challenges (ip_hash);
create index platform_challenges_expires on platform_challenges (expires_at);
grant select, insert, delete on platform_challenges to vento_platform;

-- Settings --------------------------------------------------------------------

create table platform_settings (
  id          uuid primary key default uuidv7(),
  name        text not null check (name in ('trial_days', 'electricity_on')),
  value       integer not null,
  starts_on   date not null,
  created_at  timestamptz not null default now(),
  check (case name when 'trial_days' then value between 1 and 365 else value in (0, 1) end),
  constraint platform_settings_not_past
    check (starts_on >= (created_at at time zone 'Africa/Lagos')::date)
);
create index platform_settings_in_force on platform_settings (name, starts_on desc, id desc);
grant select on platform_settings to vento_platform;
grant insert (name, value, starts_on) on platform_settings to vento_platform;
create trigger platform_settings_append_only before update or delete on platform_settings
  for each row execute function refuse_change();
create trigger platform_settings_no_truncate before truncate on platform_settings
  for each statement execute function refuse_change();

insert into platform_settings (name, value, starts_on) values ('trial_days', 30, lagos_today());

-- The value in force on a day. Null when there is none, which for a switch means off.
create function platform_setting(setting text, on_day date) returns integer language sql stable
  return (select s.value from platform_settings s
          where s.name = setting and s.starts_on <= on_day
          order by s.starts_on desc, s.id desc limit 1);

-- Activity --------------------------------------------------------------------

-- The staff member comes from the transaction and has no insert grant, so the server can't leave
-- it out. "about_estate_id", because this isn't the estate's own record.
create table platform_activity (
  id               uuid primary key default uuidv7(),
  staff_id         uuid not null default current_staff_id() references platform_staff (id),
  action           text not null,
  about_estate_id  uuid references estates (id),
  target_id        uuid,
  details          jsonb not null default '{}',
  created_at       timestamptz not null default now()
);
create index platform_activity_estate on platform_activity (about_estate_id);
create index platform_activity_staff on platform_activity (staff_id, created_at);
grant select on platform_activity to vento_platform;
grant insert (action, about_estate_id, target_id, details) on platform_activity to vento_platform;
create trigger platform_activity_append_only before update or delete on platform_activity
  for each row execute function refuse_change();
create trigger platform_activity_no_truncate before truncate on platform_activity
  for each statement execute function refuse_change();

-- Estates ---------------------------------------------------------------------

alter table estates
  add column trial_starts_on date,
  -- The last day. 30 days from 1 January ends on 30 January.
  add column trial_ends_on date,
  add column electricity_on boolean not null default false;
-- Row security hides every row from the owner too, so this would change nothing with it forced.
alter table estates no force row level security;
update estates
  set trial_starts_on = (created_at at time zone 'Africa/Lagos')::date,
      trial_ends_on = (created_at at time zone 'Africa/Lagos')::date + 29;
alter table estates force row level security;
alter table estates
  alter column trial_starts_on set not null,
  alter column trial_ends_on set not null,
  add constraint estates_trial_ends_after_start check (trial_ends_on >= trial_starts_on);

-- Blocking a phone number -----------------------------------------------------
-- Blocking raises the round. Codes and sessions from an older round never work again, even if a
-- sign-in was under way at that moment, and even after unblocking.

alter table users add column sign_in_round integer not null default 1;
alter table login_codes add column sign_in_round integer;
alter table sessions add column sign_in_round integer not null default 1;
-- From now on the server must say which round.
alter table sessions alter column sign_in_round drop default;
-- Numbers blocked before this count as blocked once, so their old sessions stay dead too.
update users set sign_in_round = 2 where status = 'blocked';

-- What platform staff can reach -----------------------------------------------

revoke all on users, estate_people, estate_roles from vento_platform;
revoke select on audit_log from vento_platform;
revoke insert on estates from vento_platform;
alter policy this_estate on estate_people to vento_app;
alter policy this_estate on estate_roles to vento_app;
alter policy this_estate on audit_log to vento_app;

-- They list every estate, and change only the one they chose.
create policy staff_list_estates on estates for select to vento_platform using (true);
grant update (trial_ends_on, electricity_on) on estates to vento_platform;

create policy staff_write_history on audit_log for insert to vento_platform
  with check (estate_id = current_estate_id() and actor_kind = 'platform'
              and actor_id = current_staff_id()
              and exists (select 1 from platform_staff s where s.id = actor_id));
-- Older platform entries name nobody. They stay as they are.
alter table audit_log add constraint audit_log_names_someone check (actor_id is not null) not valid;

-- Three narrow actions on data platform staff can't read. They run as vento_owner, which row
-- security limits too, so it needs these for the chosen estate.
create policy inside_functions on estates to vento_owner
  using (id = current_estate_id()) with check (id = current_estate_id());
create policy inside_functions on estate_people to vento_owner
  using (estate_id = current_estate_id()) with check (estate_id = current_estate_id());
create policy inside_functions on estate_roles to vento_owner
  using (estate_id = current_estate_id()) with check (estate_id = current_estate_id());

-- Sets up the chosen estate with its owner contact. One function, so staff can never add a
-- contact to an estate that exists. A repeat must match in every detail, or a wrong phone number
-- could look as if it had been corrected. Only whoever set the estate up can repeat it, within an
-- hour, and not once the contact's name was corrected. They know what they sent, so until then the
-- answer tells them nothing. After that it could be used to check guesses about the contact.
create function set_up_estate(
  estate_name text, estate_state text, estate_type text, contact_name text, contact_phone text
) returns table (repeated boolean, person_id uuid, role_id uuid)
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
#variable_conflict use_column
declare
  new_estate uuid;
  contact uuid;
begin
  insert into estates (id, name, state, management_type, trial_starts_on, trial_ends_on)
    values (current_estate_id(), estate_name, estate_state, estate_type, lagos_today(),
            lagos_today() + platform_setting('trial_days', lagos_today()) - 1)
    on conflict (id) do nothing returning id into new_estate;

  if new_estate is null then
    if not exists (
      select 1 from platform_activity a
      where a.about_estate_id = current_estate_id() and a.action = 'estate.created'
        and a.staff_id = current_staff_id() and a.created_at > now() - interval '1 hour'
    ) or exists (
      select 1 from platform_activity a
      where a.about_estate_id = current_estate_id() and a.action = 'person.renamed'
    ) or not exists (
      select 1 from estates e
      join estate_people p on p.estate_id = e.id
      join estate_roles r on r.estate_id = e.id and r.person_id = p.id
      where e.id = current_estate_id() and r.role = 'principal' and r.ended_at is null
        and e.name = estate_name and e.state = estate_state and e.management_type = estate_type
        and p.full_name = contact_name and p.phone = contact_phone
    ) then
      raise exception 'this estate was set up with other details'
        using errcode = 'check_violation', constraint = 'estates_already_set_up';
    end if;
    return query select true, null::uuid, null::uuid;
    return;
  end if;

  insert into users (phone) values (contact_phone) on conflict (phone) do nothing;
  insert into estate_people (estate_id, user_id, full_name, phone)
    select new_estate, u.id, contact_name, contact_phone from users u where u.phone = contact_phone
    returning id into contact;
  return query
    insert into estate_roles as r (estate_id, person_id, role)
      values (new_estate, contact, 'principal') returning false, r.person_id, r.id;
end $$;

-- Null when the name differs, there is no contact, or the new name is the same. The caller learns
-- nothing more.
create function correct_contact_name(previous_name text, new_name text) returns uuid
language sql security definer set search_path = pg_catalog, public, pg_temp
begin atomic
  update estate_people p set full_name = new_name
    from estate_roles r
    where p.estate_id = current_estate_id() and tidy_name(p.full_name) = tidy_name(previous_name)
      and tidy_name(previous_name) <> tidy_name(new_name)
      and r.estate_id = p.estate_id and r.person_id = p.id
      and r.role = 'principal' and r.ended_at is null
    returning p.id;
end;

-- Null when nothing changed. Blocking adds a number we don't have, so it stays blocked if an
-- estate adds it later.
create function set_phone_blocked(number text, blocked boolean) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  changed uuid;
begin
  if blocked then
    insert into users as u (phone, status) values (number, 'blocked')
      on conflict (phone) do update set status = 'blocked', sign_in_round = u.sign_in_round + 1
        where u.status <> 'blocked'
      returning u.id into changed;
  else
    update users u set status = 'active' where u.phone = number and u.status = 'blocked'
      returning u.id into changed;
  end if;
  return changed;
end $$;

revoke all on function set_up_estate(text, text, text, text, text) from public;
revoke all on function correct_contact_name(text, text) from public;
revoke all on function set_phone_blocked(text, boolean) from public;
grant execute on function set_up_estate(text, text, text, text, text) to vento_platform;
grant execute on function correct_contact_name(text, text) to vento_platform;
grant execute on function set_phone_blocked(text, boolean) to vento_platform;
