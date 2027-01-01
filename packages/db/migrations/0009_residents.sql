-- Stage 2a, part 2: a resident adds people to their own household, and says who in it can answer
-- gate requests.

-- This changes tables that every request uses. If one is busy, give up with nothing changed
-- instead of holding up every request behind us. Then run it again.
set local lock_timeout = '5s';

alter table occupancies
  -- The name as a resident typed it. Only people a resident added have one. They see this one, and
  -- never the estate's own name for the person, which would say that the estate knew the number.
  add column typed_name   text,
  add column answers_gate boolean not null default false,
  add constraint occupancies_typed_name_for_household check (
    typed_name is null or (kind = 'household' and length(typed_name) between 1 and 120)),
  add constraint occupancies_answers_gate_for_household check (
    not answers_gate or kind = 'household');
grant insert (typed_name) on occupancies to vento_app;
grant update (answers_gate) on occupancies to vento_app;

-- As in 0008, and now for people a resident adds. Still after occupancies_rules, which locks the
-- home and refuses a main person who has ended or doesn't live there.
create or replace function occupancy_stand_behind() returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
declare
  main record;
  replaced record;
begin
  if tg_op = 'INSERT' and new.typed_name is not null then
    select o.person_id, o.added_by, o.added_at, o.checked_by, o.checked_at into main
      from occupancies o
      where o.estate_id = new.estate_id and o.home_id = new.home_id and o.id = new.under_id;
    if main.person_id is null or main.person_id is distinct from current_person_id() then
      raise exception 'only the main person adds someone by a name they typed'
        using errcode = 'insufficient_privilege', constraint = 'occupancies_typed_by_main';
    end if;
    -- The home is locked, so two people can't both take the last place.
    if (select count(*) from occupancies o
        where o.estate_id = new.estate_id and o.home_id = new.home_id
          and o.typed_name is not null
          and is_current(o.starts_at, o.ends_at, clock_timestamp())) >= 10 then
      raise exception 'residents have added as many people as one home may have'
        using errcode = 'check_violation', constraint = 'occupancies_household_full';
    end if;
    -- Whoever stands behind the main person stands behind them too, and from the same moment. So
    -- both are listed again when that person stops managing. It is never saved as a check: nobody
    -- has looked at this person, and a check would hide that they once had a role.
    new.added_by := coalesce(main.checked_by, main.added_by);
    new.added_at := coalesce(main.checked_at, main.added_at);
    new.checked_by := null;
    new.checked_at := null;
  elsif tg_op = 'INSERT' then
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
  end if;

  if tg_op = 'UPDATE' and new.answers_gate is distinct from old.answers_gate then
    if current_person_id() is null or not exists (
      select 1 from occupancies o
      where o.estate_id = new.estate_id and o.home_id = new.home_id and o.id = new.under_id
        and o.person_id = current_person_id()) then
      raise exception 'only the main person says who answers gate requests'
        using errcode = 'insufficient_privilege', constraint = 'occupancies_answers_gate_by_main';
    end if;
  end if;

  if tg_op = 'UPDATE' and new.checked_at is distinct from old.checked_at then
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
