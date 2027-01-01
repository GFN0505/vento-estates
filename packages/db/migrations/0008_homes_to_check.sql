-- Stage 2a, part 1: who stands behind each person in a home. Whoever added them, until someone
-- checks the home. The list of homes to check is worked out from this and the dated roles.

-- This changes tables that every request uses. If one is busy, give up with nothing changed
-- instead of holding up every request behind us. Then run it again.
set local lock_timeout = '5s';

-- The estate's own record of the person acting. Empty means we don't know.
create function current_person_id() returns uuid language sql stable
  return nullif(current_setting('app.person_id', true), '')::uuid;

-- The API can't write any of these. It may ask for a check by changing checked_at, and the trigger
-- below fills in who and when.
alter table occupancies
  add column added_by   uuid,
  add column added_at   timestamptz,
  add column checked_by uuid,
  add column checked_at timestamptz,
  add constraint occupancies_added_by
    foreign key (estate_id, added_by) references estate_people (estate_id, id),
  add constraint occupancies_checked_by
    foreign key (estate_id, checked_by) references estate_people (estate_id, id),
  add constraint occupancies_added_whole check ((added_by is null) = (added_at is null)),
  add constraint occupancies_checked_whole check ((checked_by is null) = (checked_at is null));
grant update (checked_at) on occupancies to vento_app;

-- Links from before -------------------------------------------------------------
-- From the history entry for adding the person. A link made by changing whether an owner lives
-- there has no such entry, so it takes the latest one for the same home, person and kind. A link
-- with no entry stays empty, and its home is listed.
--
-- Row security hides the rows from us too, and the triggers refuse to touch links that have
-- ended. Both are back before this transaction ends.
alter table occupancies no force row level security;
alter table audit_log   no force row level security;
alter table occupancies disable trigger user;

-- Without up-to-date statistics PostgreSQL compares every link with every entry, which took half a
-- minute for 27,500 links.
analyze occupancies, audit_log;

update occupancies o set added_by = first.actor_id, added_at = first.starts_at
from (
  select distinct on (l.id) l.id, e.actor_id, f.starts_at
  from occupancies l
  join audit_log e on e.estate_id = l.estate_id
    and e.action = 'occupancy.added' and e.actor_kind = 'person'
    and e.details ->> 'homeId' = l.home_id::text
    and e.details ->> 'personId' = l.person_id::text
    and e.details ->> 'kind' = l.kind
  join occupancies f on f.estate_id = e.estate_id and f.id = e.target_id
  where f.id = l.id
     or (f.starts_at <= l.starts_at
         and exists (select 1 from audit_log c
                     where c.estate_id = l.estate_id and c.target_id = l.id
                       and c.action = 'occupancy.lives_here_changed'))
  order by l.id, f.starts_at desc, e.id desc
) first
where o.id = first.id;

alter table occupancies enable trigger user;
alter table occupancies force row level security;
alter table audit_log   force row level security;

-- Triggers ----------------------------------------------------------------------
-- PostgreSQL runs triggers for the same event in name order. Both orders below matter, and tests
-- check them.

-- After occupancies_rules, which refuses ended links and chooses the start.
create function occupancy_stand_behind() returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
declare
  replaced record;
begin
  if tg_op = 'INSERT' then
    -- As in occupancy_rules: a link that replaces one ended in this same transaction. The same
    -- person is still there, so nothing about who stands behind them has changed.
    select o.added_by, o.added_at, o.checked_by, o.checked_at into replaced from occupancies o
      where o.estate_id = new.estate_id and o.home_id = new.home_id
        and o.person_id = new.person_id and o.kind = new.kind
        and o.ends_at = new.starts_at and o.xmin = pg_current_xact_id()::xid;
    if found then
      new.added_by := replaced.added_by;
      new.added_at := replaced.added_at;
      new.checked_by := replaced.checked_by;
      new.checked_at := replaced.checked_at;
    else
      new.added_by := current_person_id();
      new.added_at := case when new.added_by is not null then new.starts_at end;
      new.checked_by := null;
      new.checked_at := null;
    end if;
  elsif new.checked_at is distinct from old.checked_at then
    if current_person_id() is null then
      raise exception 'a check needs someone who made it'
        using errcode = 'insufficient_privilege', constraint = 'occupancies_check_by_someone';
    end if;
    -- Except the contact, or their own home could stay listed for ever.
    if exists (select 1 from occupancies o
               where o.estate_id = new.estate_id and o.home_id = new.home_id
                 and o.person_id = current_person_id()
                 and is_current(o.starts_at, o.ends_at, clock_timestamp()))
       and not exists (select 1 from estate_roles r
                       where r.estate_id = new.estate_id and r.person_id = current_person_id()
                         and r.role = 'principal' and r.ended_at is null) then
      raise exception 'nobody checks their own home'
        using errcode = 'check_violation', constraint = 'occupancies_not_own_check';
    end if;
    new.checked_by := current_person_id();
    new.checked_at := clock_timestamp();
  end if;
  return new;
end $$;
create trigger occupancies_stand_behind before insert or update on occupancies
  for each row execute function occupancy_stand_behind();

-- A check reads what the person has lost, then sets its time. Ending a role or company access sets
-- its time too. Each takes this lock first, so a check can't be dated after a loss it never saw.
-- It waits as long as the transaction's lock_timeout allows, like a wait for a row. Lock several
-- people in id order, after the homes.
create function take_person(person uuid) returns void language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('person:' || person::text, 0));
end $$;
create function person_waits() returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
begin
  perform take_person(new.person_id);
  return new;
end $$;
-- Before estate_roles_end_once and company_estate_access_rules, which set the time.
create trigger estate_roles_before_end before update on estate_roles
  for each row when (new.ended_at is distinct from old.ended_at) execute function person_waits();
create trigger company_estate_access_before_end before update on company_estate_access
  for each row when (new.ended_at is distinct from old.ended_at) execute function person_waits();
