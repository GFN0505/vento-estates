-- Fixes from the stage 1b review.

-- PostgreSQL looks in a session's own temporary tables first. Someone who could run SQL as the
-- API could hide a real table behind an empty one and fool a trigger. So nobody can make them,
-- and the functions that name tables look there last.
do $$ begin
  execute format('revoke temporary on database %I from public', current_database());
end $$;

alter function refuse_change()     set search_path = pg_catalog, public, pg_temp;
alter function role_ends_once()    set search_path = pg_catalog, public, pg_temp;
alter function home_rules()        set search_path = pg_catalog, public, pg_temp;
alter function household_follows() set search_path = pg_catalog, public, pg_temp;

-- Used in policies and for every row, so these must stay quick. A setting would slow them down.
-- Written this way, PostgreSQL fixes what each name means now, and no search happens later.
create or replace function current_estate_id() returns uuid language sql stable
  return nullif(current_setting('app.estate_id', true), '')::uuid;
create or replace function current_user_id() returns uuid language sql stable
  return nullif(current_setting('app.user_id', true), '')::uuid;
create or replace function is_current(
  starts_at timestamptz, ends_at timestamptz, at timestamptz default now()
) returns boolean language sql immutable
  return starts_at <= at and (ends_at is null or ends_at > at);

-- As in 0003, except for how a new link's start is chosen.
create or replace function occupancy_rules() returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
declare
  home_archived_at timestamptz;
  main record;
begin
  -- Every change to a home's people waits for the home, so they happen one at a time.
  select archived_at into home_archived_at from homes
    where estate_id = new.estate_id and id = new.home_id for no key update;

  if tg_op = 'INSERT' then
    if home_archived_at is not null then
      raise exception 'an archived home can''t take people'
        using errcode = 'check_violation', constraint = 'homes_archived';
    end if;
    -- A link that replaces one ended in this same transaction starts at that exact moment, so
    -- there is no gap. Otherwise it starts now, after the wait, so it can't overlap someone who
    -- ended meanwhile.
    new.starts_at := coalesce(
      (select max(o.ends_at) from occupancies o
        where o.estate_id = new.estate_id and o.home_id = new.home_id
          and o.person_id = new.person_id and o.kind = new.kind
          and o.ends_at <= clock_timestamp()
          and o.xmin = pg_current_xact_id()::xid),
      clock_timestamp());
  else
    if old.ends_at <= clock_timestamp() then
      raise exception 'an ended link can''t change'
        using errcode = 'check_violation', constraint = 'occupancies_ended';
    end if;
    if new.own_ends_at is distinct from old.own_ends_at and new.own_ends_at < now() then
      raise exception 'a link can''t end in the past'
        using errcode = 'check_violation', constraint = 'occupancies_end_not_past';
    end if;
  end if;

  new.ends_at := new.own_ends_at;
  if new.kind = 'household' then
    select o.kind, o.lives_here, o.ends_at into main from occupancies o
      where o.estate_id = new.estate_id and o.home_id = new.home_id and o.id = new.under_id;
    if found then
      if main.kind = 'household' or not main.lives_here then
        raise exception 'household members are under an owner or tenant who lives there'
          using errcode = 'check_violation', constraint = 'occupancies_under_who_lives_here';
      end if;
      if tg_op = 'INSERT' and main.ends_at <= clock_timestamp() then
        raise exception 'the main person has ended'
          using errcode = 'check_violation', constraint = 'occupancies_ended';
      end if;
      -- "least" skips an empty date.
      new.ends_at := least(new.own_ends_at, main.ends_at);
    end if;
  end if;
  return new;
end $$;
