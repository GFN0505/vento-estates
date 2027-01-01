-- Stage 1b, part 3: management companies, which estates they run, and who from them can open each.
-- Access is worked out from these rows at each request and never copied into estate_roles.

-- This changes estates, estate_roles and audit_log, which every request uses. If one is busy, give
-- up with nothing changed instead of holding up every request behind us. Then run it again.
set local lock_timeout = '5s';

-- The company, and the company person acting, in this transaction. Empty means none.
create function current_company_id() returns uuid language sql stable
  return nullif(current_setting('app.company_id', true), '')::uuid;
create function current_member_id() returns uuid language sql stable
  return nullif(current_setting('app.member_id', true), '')::uuid;
-- The one person a company is choosing for an estate, or whose access it is ending.
create function current_chosen_user_id() returns uuid language sql stable
  return nullif(current_setting('app.chosen_user_id', true), '')::uuid;
-- Set only while looking up the company a contact typed the code of.
create function current_company_code() returns text language sql stable
  return nullif(current_setting('app.company_code', true), '');

-- Lock numbers. Always lock in this order: company, estate (several in id order), other rows.
create function company_lock_key(company uuid) returns bigint language sql immutable
  return hashtextextended('company:' || company::text, 0);
create function estate_lock_key(estate uuid) returns bigint language sql immutable
  return hashtextextended('estate:' || estate::text, 0);

-- Requests share an estate. Changing its company needs it alone: that waits for requests already
-- running, and later ones wait behind it. So it waits only briefly, and a slow request can't keep
-- everyone else out. The limits end with each function, so waiting for a row works as before.
create function share_estate(estate uuid) returns void language plpgsql
set lock_timeout = '4s' set search_path = pg_catalog, public, pg_temp as $$
begin
  perform pg_advisory_xact_lock_shared(estate_lock_key(estate));
end $$;
create function take_estate(estate uuid) returns void language plpgsql
set lock_timeout = '2s' set search_path = pg_catalog, public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(estate_lock_key(estate));
end $$;
create function take_company(company uuid) returns void language plpgsql
set lock_timeout = '2s' set search_path = pg_catalog, public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(company_lock_key(company));
end $$;

create table management_companies (
  id          uuid primary key default uuidv7(),
  name        text not null check (length(name) between 1 and 120),
  -- What an estate's contact types to find the company. It never changes.
  code        text not null check (code ~ '^[2-9A-HJ-NP-Z]{8}$'),
  created_at  timestamptz not null default now(),
  constraint management_companies_one_code unique (code)
);

-- Added and ended, never changed, so a row is its own record of who did what.
create table company_members (
  id          uuid primary key default uuidv7(),
  company_id  uuid not null references management_companies (id),
  user_id     uuid not null references users (id),
  full_name   text not null check (length(full_name) between 1 and 120),
  is_admin    boolean not null,
  -- Empty for the first admin, whom our staff added.
  added_by    uuid,
  created_at  timestamptz not null default clock_timestamp(),
  ended_by    uuid,
  ended_at    timestamptz check (ended_at >= created_at),
  check ((ended_at is null) = (ended_by is null)),
  unique (company_id, id),
  foreign key (company_id, added_by) references company_members (company_id, id),
  foreign key (company_id, ended_by) references company_members (company_id, id)
);
create unique index company_members_one_current on company_members (company_id, user_id)
  where ended_at is null;
create index company_members_user on company_members (user_id);

create table management_appointments (
  id          uuid primary key default uuidv7(),
  estate_id   uuid not null references estates (id),
  company_id  uuid not null references management_companies (id),
  started_at  timestamptz not null default clock_timestamp(),
  ended_at    timestamptz check (ended_at >= started_at),
  unique (estate_id, id, company_id)
);
create unique index management_appointments_one_current on management_appointments (estate_id)
  where ended_at is null;
create index management_appointments_company on management_appointments (company_id);

-- Belongs to one appointment and one membership. Neither can be reopened, so a company that comes
-- back, or a person added again, starts with nobody chosen.
create table company_estate_access (
  id              uuid primary key default uuidv7(),
  estate_id       uuid not null references estates (id),
  appointment_id  uuid not null,
  company_id      uuid not null,
  member_id       uuid not null,
  person_id       uuid not null,
  started_at      timestamptz not null default clock_timestamp(),
  ended_at        timestamptz check (ended_at >= started_at),
  foreign key (estate_id, appointment_id, company_id)
    references management_appointments (estate_id, id, company_id),
  foreign key (company_id, member_id) references company_members (company_id, id),
  foreign key (estate_id, person_id) references estate_people (estate_id, id)
);
create unique index company_estate_access_one_current
  on company_estate_access (appointment_id, member_id) where ended_at is null;
create index company_estate_access_person on company_estate_access (person_id, estate_id);
create index company_estate_access_estate on company_estate_access (estate_id);
create index company_estate_access_member on company_estate_access (member_id);

-- Triggers --------------------------------------------------------------------
-- They run as the caller. For a row outside the current estate or company they do nothing, so the
-- policy gives the refusal. Each check is a new statement after the lock, so it sees what the
-- transaction we waited for did. Times come from the clock, for the same reason.

create function company_member_rules() returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.company_id is distinct from current_company_id() then
    return new;
  end if;
  perform pg_advisory_xact_lock(company_lock_key(new.company_id));

  -- Our staff add the first admin through set_up_company, and nobody after that.
  if tg_op = 'INSERT' and current_user = 'vento_owner' and new.is_admin
     and not exists (select 1 from company_members m where m.company_id = new.company_id) then
    return new;
  end if;
  if not exists (select 1 from company_members m
                 where m.company_id = new.company_id and m.id = current_member_id()
                   and m.is_admin and m.ended_at is null) then
    raise exception 'only a current company admin can do this'
      using errcode = 'insufficient_privilege', constraint = 'company_members_by_admin';
  end if;

  if tg_op = 'INSERT' then
    new.added_by := current_member_id();
    new.created_at := clock_timestamp();
    return new;
  end if;
  if old.ended_at is not null then
    raise exception 'a removed company person can''t change'
      using errcode = 'check_violation', constraint = 'company_members_ended';
  end if;
  if new.ended_at is not null then
    -- So an admin always remains: whoever removes the others can't remove themselves.
    if old.id = current_member_id() then
      raise exception 'nobody can remove themselves'
        using errcode = 'check_violation', constraint = 'company_members_not_self';
    end if;
    new.ended_at := clock_timestamp();
    new.ended_by := current_member_id();
  end if;
  return new;
end $$;
create trigger company_members_rules before insert or update on company_members
  for each row execute function company_member_rules();

create function appointment_rules() returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.estate_id is distinct from current_estate_id() or current_company_id() is not null then
    return new;
  end if;
  perform pg_advisory_xact_lock(estate_lock_key(new.estate_id));
  if tg_op = 'INSERT' then
    new.started_at := clock_timestamp();
  elsif old.ended_at is not null then
    raise exception 'an ended appointment can''t change'
      using errcode = 'check_violation', constraint = 'management_appointments_ended';
  elsif new.ended_at is not null then
    new.ended_at := clock_timestamp();
  end if;
  return new;
end $$;
create trigger management_appointments_rules before insert or update on management_appointments
  for each row execute function appointment_rules();

create function company_access_rules() returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.estate_id is distinct from current_estate_id()
     or new.company_id is distinct from current_company_id() then
    return new;
  end if;
  perform pg_advisory_xact_lock(company_lock_key(new.company_id));
  perform pg_advisory_xact_lock_shared(estate_lock_key(new.estate_id));

  if not exists (select 1 from company_members m
                 where m.company_id = new.company_id and m.id = current_member_id()
                   and m.is_admin and m.ended_at is null) then
    raise exception 'only a current company admin can do this'
      using errcode = 'insufficient_privilege', constraint = 'company_estate_access_by_admin';
  end if;
  if not exists (select 1 from management_appointments a
                 where a.id = new.appointment_id and a.estate_id = new.estate_id
                   and a.company_id = new.company_id and a.ended_at is null)
     or not exists (select 1 from company_members m
                    where m.company_id = new.company_id and m.id = new.member_id
                      and m.ended_at is null) then
    raise exception 'the appointment and the company person must be current'
      using errcode = 'check_violation', constraint = 'company_estate_access_is_current';
  end if;

  if tg_op = 'INSERT' then
    if not exists (select 1 from company_members m join estate_people p on p.user_id = m.user_id
                   where m.id = new.member_id and p.id = new.person_id
                     and p.estate_id = new.estate_id) then
      raise exception 'the company person and the estate''s person must be the same user'
        using errcode = 'check_violation', constraint = 'company_estate_access_same_user';
    end if;
    new.started_at := clock_timestamp();
  elsif old.ended_at is not null then
    raise exception 'ended access can''t change'
      using errcode = 'check_violation', constraint = 'company_estate_access_ended';
  elsif new.ended_at is not null then
    new.ended_at := clock_timestamp();
  end if;
  return new;
end $$;
create trigger company_estate_access_rules before insert or update on company_estate_access
  for each row execute function company_access_rules();

-- A role's times come from the clock too. Otherwise a role given by a request that waited for a
-- replacement would seem to start before it, and the access review would name the wrong company.
create function role_starts_now() returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
begin
  new.started_at := clock_timestamp();
  return new;
end $$;
create trigger estate_roles_start_now before insert on estate_roles
  for each row execute function role_starts_now();

-- As in 0002, except that it ends by the clock, so never before it started.
create or replace function role_ends_once() returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.ended_at is distinct from old.ended_at then
    if old.ended_at is not null or new.ended_at is distinct from now() then
      raise exception 'a role can only be ended once, now' using errcode = 'insufficient_privilege';
    end if;
    new.ended_at := clock_timestamp();
  end if;
  return new;
end $$;

-- Row-level security ----------------------------------------------------------
-- PostgreSQL refuses a query when two tables' policies read each other. So each may read only
-- tables further along: estates and management_companies, then management_appointments and
-- company_members, then company_estate_access, then estate_people.

alter table management_companies    enable row level security;
alter table management_companies    force  row level security;
alter table company_members         enable row level security;
alter table company_members         force  row level security;
alter table management_appointments enable row level security;
alter table management_appointments force  row level security;
alter table company_estate_access   enable row level security;
alter table company_estate_access   force  row level security;

create policy this_estate on management_appointments to vento_app
  using (estate_id = current_estate_id()) with check (estate_id = current_estate_id());
create policy this_estate on company_estate_access to vento_app
  using (estate_id = current_estate_id()) with check (estate_id = current_estate_id());

-- A company that has chosen no estate yet. Once one is chosen, estate tables show only that one.
create policy this_company on management_appointments for select to vento_app
  using (company_id = current_company_id() and ended_at is null and current_estate_id() is null);
create policy this_company on company_estate_access for select to vento_app
  using (company_id = current_company_id() and current_estate_id() is null);
create policy this_company on estates for select to vento_app
  using (current_estate_id() is null
         and exists (select 1 from management_appointments a
                     where a.estate_id = estates.id and a.company_id = current_company_id()
                       and a.ended_at is null));
create policy this_company on company_members to vento_app
  using (company_id = current_company_id()) with check (company_id = current_company_id());
create policy this_company on management_companies for select to vento_app
  using (id = current_company_id());

-- An estate sees the companies it ever appointed, and the people they ever chose for it. A
-- company working in that estate doesn't see the others.
create policy this_estate on company_members for select to vento_app
  using (current_company_id() is null
         and exists (select 1 from company_estate_access x
                     where x.member_id = company_members.id
                       and x.estate_id = current_estate_id()));
create policy this_estate on management_companies for select to vento_app
  using (current_company_id() is null
         and exists (select 1 from management_appointments a
                     where a.company_id = management_companies.id
                       and a.estate_id = current_estate_id()));
create policy by_code on management_companies for select to vento_app
  using (code = current_company_code());

-- A signed-in person's own links, before they choose an estate or a company.
create policy own_links on company_estate_access for select to vento_app
  using (exists (select 1 from estate_people p
                 where p.id = person_id and p.user_id = current_user_id()));
create policy own_links on management_appointments for select to vento_app
  using (exists (select 1 from company_estate_access x
                 join estate_people p on p.id = x.person_id
                 where x.appointment_id = management_appointments.id
                   and p.user_id = current_user_id()));
create policy own_links on company_members for select to vento_app
  using (user_id = current_user_id());
create policy own_links on management_companies for select to vento_app
  using (exists (select 1 from company_members m
                 where m.company_id = management_companies.id and m.user_id = current_user_id()
                   and m.ended_at is null));

-- A third way to open an estate, beside a current role and a current home.
drop policy own_links on estates;
create policy own_links on estates for select to vento_app
  using (exists (select 1 from estate_people p
                 where p.estate_id = estates.id and p.user_id = current_user_id()
                   and (exists (select 1 from estate_roles r
                                where r.estate_id = p.estate_id and r.person_id = p.id
                                  and r.ended_at is null)
                     or exists (select 1 from occupancies o
                                where o.estate_id = p.estate_id and o.person_id = p.id
                                  and is_current(o.starts_at, o.ends_at))
                     or exists (select 1 from company_estate_access x
                                join management_appointments a on a.id = x.appointment_id
                                join company_members m on m.id = x.member_id
                                where x.estate_id = p.estate_id and x.person_id = p.id
                                  and x.ended_at is null and a.ended_at is null
                                  and m.ended_at is null))));

-- Restrictive policies are added to the others with AND, so these can only narrow access.
-- A company can't appoint itself, or end an appointment.
create policy estate_appoints on management_appointments as restrictive for insert to vento_app
  with check (current_company_id() is null);
create policy estate_ends on management_appointments as restrictive for update to vento_app
  using (current_company_id() is null);
-- Only the company chooses its people, and only its own.
create policy company_chooses on company_estate_access as restrictive for insert to vento_app
  with check (company_id = current_company_id());
create policy company_ends on company_estate_access as restrictive for update to vento_app
  using (company_id = current_company_id());

-- While a company is set, the estate's own records are closed: no homes, no roles, no history, and
-- of its people only the one being chosen. So a mistake in the server can't show a company an
-- estate, or let it give itself more than access.
create policy not_for_companies on homes as restrictive to vento_app
  using (current_company_id() is null);
create policy not_for_companies on occupancies as restrictive to vento_app
  using (current_company_id() is null);
create policy not_for_companies on estate_roles as restrictive to vento_app
  using (current_company_id() is null);
create policy not_for_companies on audit_log as restrictive for select to vento_app
  using (current_company_id() is null);
create policy companies_rename_nobody on estate_people as restrictive for update to vento_app
  using (current_company_id() is null);
create policy companies_see_who_they_choose on estate_people as restrictive to vento_app
  using (current_company_id() is null or user_id = current_chosen_user_id());
create policy companies_rename_no_estates on estates as restrictive for update to vento_app
  using (current_company_id() is null);
-- Nor the companies that were there before it.
create policy companies_see_their_own on management_appointments as restrictive for select
  to vento_app using (current_company_id() is null or company_id = current_company_id());
create policy companies_see_their_own on company_estate_access as restrictive for select
  to vento_app using (current_company_id() is null or company_id = current_company_id());

grant select on management_companies, company_members, management_appointments,
  company_estate_access to vento_app;
grant insert (company_id, user_id, full_name, is_admin) on company_members to vento_app;
grant update (ended_at) on company_members to vento_app;
grant insert (estate_id, company_id) on management_appointments to vento_app;
grant update (ended_at) on management_appointments to vento_app;
grant insert (estate_id, appointment_id, company_id, member_id, person_id)
  on company_estate_access to vento_app;
grant update (ended_at) on company_estate_access to vento_app;

-- History ---------------------------------------------------------------------
-- A company admin may have no record in the estate, so the entry holds their company_members id.
-- The estate is shown the company's name only.

alter table audit_log drop constraint audit_log_actor_kind_check;
alter table audit_log add constraint audit_log_actor_kind_check
  check (actor_kind in ('person', 'platform', 'company'));
drop policy app_acts_as_people on audit_log;
create policy app_acts_as_people on audit_log as restrictive for insert to vento_app
  with check (
    (actor_kind = 'person' and current_company_id() is null)
    or (actor_kind = 'company' and actor_id = current_member_id()
        and exists (select 1 from company_members m
                    where m.id = actor_id and m.company_id = current_company_id())
        -- Only about itself, and only while it is there.
        and details ->> 'companyId' = current_company_id()::text
        and exists (select 1 from management_appointments a
                    where a.estate_id = audit_log.estate_id
                      and a.company_id = current_company_id() and a.ended_at is null)));

-- What platform staff can reach -----------------------------------------------
-- Every company's name and code. Never its people, or which estates it runs.

grant select on management_companies to vento_platform;
create policy staff_list_companies on management_companies for select to vento_platform using (true);

create policy inside_functions on management_companies to vento_owner
  using (id = current_company_id()) with check (id = current_company_id());
create policy inside_functions on company_members to vento_owner
  using (company_id = current_company_id()) with check (company_id = current_company_id());

-- Sets up the chosen company with its first admin. One function, so staff can never add an admin
-- to a company that exists and open its estates. Repeats follow the same rules as set_up_estate.
-- Returns true for a repeat, which keeps the code made the first time.
create function set_up_company(
  company_name text, company_code text, admin_name text, admin_phone text
) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  new_company uuid;
begin
  insert into management_companies (id, name, code)
    values (current_company_id(), company_name, company_code)
    on conflict (id) do nothing returning id into new_company;

  if new_company is null then
    if not exists (
      select 1 from platform_activity a
      where a.target_id = current_company_id() and a.action = 'company.created'
        and a.staff_id = current_staff_id() and a.created_at > now() - interval '1 hour'
    ) or not exists (
      select 1 from management_companies c
      join company_members m on m.company_id = c.id and m.added_by is null
      join users u on u.id = m.user_id
      where c.id = current_company_id() and c.name = company_name
        and m.full_name = admin_name and u.phone = admin_phone
    ) then
      raise exception 'this company was set up with other details'
        using errcode = 'check_violation', constraint = 'management_companies_already_set_up';
    end if;
    return true;
  end if;

  insert into users (phone) values (admin_phone) on conflict (phone) do nothing;
  insert into company_members (company_id, user_id, full_name, is_admin)
    select new_company, u.id, admin_name, true from users u where u.phone = admin_phone;
  return false;
end $$;
revoke all on function set_up_company(text, text, text, text) from public;
grant execute on function set_up_company(text, text, text, text) to vento_platform;
