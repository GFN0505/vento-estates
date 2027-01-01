-- Stage 1b: homes, and who lives in or owns them.

-- Lets one exclusion rule compare ids and date ranges together.
create extension if not exists btree_gist;

/* The one test for "does this link give access at that moment". The end itself is not included. */
create function is_current(starts_at timestamptz, ends_at timestamptz, at timestamptz default now())
returns boolean language sql immutable
  as $$ select starts_at <= at and (ends_at is null or ends_at > at) $$;

create table homes (
  id           uuid primary key default uuidv7(),
  estate_id    uuid not null references estates (id),
  label        text not null check (length(label) between 1 and 60 and label = btrim(label)),
  version      integer not null default 1,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (estate_id, id)
);
create unique index homes_one_label on homes (estate_id, lower(label)) where archived_at is null;

create table occupancies (
  id           uuid primary key default uuidv7(),
  estate_id    uuid not null references estates (id),
  home_id      uuid not null,
  person_id    uuid not null,
  kind         text not null check (kind in ('owner', 'tenant', 'household')),
  lives_here   boolean not null,
  -- The owner or tenant a household member lives with.
  under_id     uuid,
  starts_at    timestamptz not null default clock_timestamp(),
  -- What the manager chose for this person.
  own_ends_at  timestamptz,
  -- When access really stops. Only the trigger below sets it. Always check this one.
  ends_at      timestamptz,
  created_at   timestamptz not null default now(),
  constraint occupancies_ends_after_start check (ends_at >= starts_at),
  constraint occupancies_only_owners_live_elsewhere check (lives_here or kind = 'owner'),
  constraint occupancies_under_for_household check ((kind = 'household') = (under_id is not null)),
  unique (estate_id, id),
  unique (estate_id, home_id, id),
  foreign key (estate_id, home_id) references homes (estate_id, id),
  foreign key (estate_id, person_id) references estate_people (estate_id, id),
  constraint occupancies_under_same_home
    foreign key (estate_id, home_id, under_id) references occupancies (estate_id, home_id, id),
  constraint occupancies_one_link_each exclude using gist
    (estate_id with =, home_id with =, person_id with =, tstzrange(starts_at, ends_at) with &&),
  constraint occupancies_one_owner exclude using gist
    (estate_id with =, home_id with =, tstzrange(starts_at, ends_at) with &&) where (kind = 'owner'),
  constraint occupancies_one_tenant exclude using gist
    (estate_id with =, home_id with =, tstzrange(starts_at, ends_at) with &&) where (kind = 'tenant')
);
create index occupancies_person on occupancies (estate_id, person_id);
create index occupancies_under on occupancies (estate_id, under_id);

-- Triggers --------------------------------------------------------------------
-- They run as the caller, so row security applies inside them too. Where a linked row can't be
-- seen they do nothing, and the policy or the foreign key refuses the change.
-- Each rule has a constraint name, which the server turns into a clear answer.

create function home_rules() returns trigger language plpgsql as $$
begin
  if old.archived_at is not null then
    raise exception 'an archived home can''t change'
      using errcode = 'check_violation', constraint = 'homes_archived';
  end if;
  if new.archived_at is not null then
    new.archived_at := now();
    -- Compared with the clock, not now(): we may have waited for someone being added.
    if exists (select 1 from occupancies o
               where o.estate_id = new.estate_id and o.home_id = new.id
                 and (o.ends_at is null or o.ends_at > clock_timestamp())) then
      raise exception 'people still have this home'
        using errcode = 'check_violation', constraint = 'homes_archive_when_empty';
    end if;
  end if;
  return new;
end $$;
create trigger homes_rules before update on homes
  for each row execute function home_rules();

create function occupancy_rules() returns trigger language plpgsql as $$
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
    -- After the wait, so it can't overlap someone who ended meanwhile.
    new.starts_at := clock_timestamp();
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
create trigger occupancies_rules before insert or update on occupancies
  for each row execute function occupancy_rules();

-- Household members follow the person they are under. Setting a column to itself is enough to
-- make the trigger above work out ends_at again, and is all the API's role may do.
create function household_follows() returns trigger language plpgsql as $$
begin
  update occupancies set own_ends_at = own_ends_at
    where estate_id = new.estate_id and under_id = new.id
      and (ends_at is null or ends_at > clock_timestamp());
  return null;
end $$;
create trigger occupancies_household_follows after update on occupancies
  for each row when (new.kind <> 'household' and new.ends_at is distinct from old.ends_at)
  execute function household_follows();

-- Row-level security ----------------------------------------------------------
-- Platform staff get no grant: they never see homes or who lives in them.

alter table homes       enable row level security;
alter table homes       force  row level security;
alter table occupancies enable row level security;
alter table occupancies force  row level security;

create policy this_estate on homes to vento_app
  using (estate_id = current_estate_id()) with check (estate_id = current_estate_id());
create policy this_estate on occupancies to vento_app
  using (estate_id = current_estate_id()) with check (estate_id = current_estate_id());

create policy own_links on occupancies for select to vento_app
  using (exists (select 1 from estate_people p
                 where p.id = person_id and p.user_id = current_user_id()));

-- A current home now opens the estate as well as a current role.
drop policy own_links on estates;
create policy own_links on estates for select to vento_app
  using (exists (select 1 from estate_people p
                 where p.estate_id = estates.id and p.user_id = current_user_id()
                   and (exists (select 1 from estate_roles r
                                where r.estate_id = p.estate_id and r.person_id = p.id
                                  and r.ended_at is null)
                     or exists (select 1 from occupancies o
                                where o.estate_id = p.estate_id and o.person_id = p.id
                                  and is_current(o.starts_at, o.ends_at)))));

grant select on homes, occupancies to vento_app;
grant insert (estate_id, label) on homes to vento_app;
grant update (label, version, archived_at) on homes to vento_app;
grant insert (estate_id, home_id, person_id, kind, lives_here, under_id) on occupancies to vento_app;
grant update (own_ends_at) on occupancies to vento_app;
grant update (full_name) on estate_people to vento_app;
