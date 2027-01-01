-- Stage 1a: sign-in, estates, people, roles and the audit log.
-- Run by vento_owner. The API uses vento_app. Platform tools use vento_platform.

revoke all on schema public from public;
grant usage on schema public to vento_app, vento_platform;

-- The estate or user for the current transaction. Empty means "none", which matches no rows.
create function current_estate_id() returns uuid language sql stable
  as $$ select nullif(current_setting('app.estate_id', true), '')::uuid $$;
create function current_user_id() returns uuid language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

-- Shared across estates -------------------------------------------------------

create table users (
  id          uuid primary key default uuidv7(),
  phone       text not null unique check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  status      text not null default 'active' check (status in ('active', 'blocked')),
  created_at  timestamptz not null default now()
);
grant select on users to vento_app, vento_platform;
grant insert (phone) on users to vento_app, vento_platform;

create table login_codes (
  id           uuid primary key default uuidv7(),
  phone_hash   bytea not null,
  ip_hash      bytea not null,
  code_hash    bytea not null,
  attempts     integer not null default 0,
  expires_at   timestamptz not null,
  consumed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index login_codes_phone on login_codes (phone_hash, created_at desc);
create index login_codes_ip on login_codes (ip_hash, created_at desc);
create index login_codes_created on login_codes (created_at);
grant select, insert, update, delete on login_codes to vento_app;

create table sessions (
  id          uuid primary key default uuidv7(),
  user_id     uuid not null references users (id),
  token_hash  bytea not null unique,
  client      text not null check (client in ('web', 'mobile')),
  expires_at  timestamptz not null,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index sessions_user on sessions (user_id);
grant select, insert on sessions to vento_app;
grant update (revoked_at) on sessions to vento_app;

-- Estate data -----------------------------------------------------------------

create table estates (
  id               uuid primary key default uuidv7(),
  name             text not null check (length(name) between 1 and 120),
  state            text not null,
  management_type  text not null check (management_type in ('association', 'manager')),
  created_at       timestamptz not null default now()
);

create table estate_people (
  id          uuid primary key default uuidv7(),
  estate_id   uuid not null references estates (id),
  user_id     uuid not null references users (id),
  full_name   text not null check (length(full_name) between 1 and 120),
  phone       text not null,
  created_at  timestamptz not null default now(),
  unique (estate_id, id),
  unique (estate_id, phone),
  unique (estate_id, user_id)
);
create index estate_people_user on estate_people (user_id);

create table estate_roles (
  id          uuid primary key default uuidv7(),
  estate_id   uuid not null references estates (id),
  person_id   uuid not null,
  role        text not null
              check (role in ('principal', 'manager', 'committee', 'staff', 'guard')),
  started_at  timestamptz not null default now(),
  ended_at    timestamptz check (ended_at >= started_at),
  unique (estate_id, id),
  foreign key (estate_id, person_id) references estate_people (estate_id, id)
);
create unique index estate_roles_one_current on estate_roles (estate_id, person_id, role)
  where ended_at is null;
create unique index estate_roles_one_principal on estate_roles (estate_id)
  where role = 'principal' and ended_at is null;

create table audit_log (
  id          uuid primary key default uuidv7(),
  estate_id   uuid not null references estates (id),
  actor_kind  text not null check (actor_kind in ('person', 'platform')),
  actor_id    uuid,
  action      text not null,
  target_id   uuid,
  details     jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  check (actor_kind <> 'person' or actor_id is not null)
);
create index audit_log_estate on audit_log (estate_id, id desc);

-- The audit log can't be changed, even by the role that owns it.
create function refuse_change() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'insufficient_privilege';
end $$;
create trigger audit_log_append_only before update or delete on audit_log
  for each row execute function refuse_change();
create trigger audit_log_no_truncate before truncate on audit_log
  for each statement execute function refuse_change();

-- Row-level security ----------------------------------------------------------

alter table estates       enable row level security;
alter table estates       force  row level security;
alter table estate_people enable row level security;
alter table estate_people force  row level security;
alter table estate_roles  enable row level security;
alter table estate_roles  force  row level security;
alter table audit_log     enable row level security;
alter table audit_log     force  row level security;

create policy this_estate on estates to vento_app, vento_platform
  using (id = current_estate_id()) with check (id = current_estate_id());
create policy this_estate on estate_people to vento_app, vento_platform
  using (estate_id = current_estate_id()) with check (estate_id = current_estate_id());
create policy this_estate on estate_roles to vento_app, vento_platform
  using (estate_id = current_estate_id()) with check (estate_id = current_estate_id());
create policy this_estate on audit_log to vento_app, vento_platform
  using (estate_id = current_estate_id()) with check (estate_id = current_estate_id());

-- Lets a signed-in person list the estates they belong to, before choosing one.
-- The server never sets app.user_id and app.estate_id in the same transaction.
create policy own_links on estate_people for select to vento_app
  using (user_id = current_user_id());
create policy own_links on estate_roles for select to vento_app
  using (exists (select 1 from estate_people p
                 where p.id = person_id and p.user_id = current_user_id()));
create policy own_links on estates for select to vento_app
  using (exists (select 1 from estate_people p
                 join estate_roles r on r.person_id = p.id and r.ended_at is null
                 where p.estate_id = estates.id and p.user_id = current_user_id()));

grant select on estates, estate_people, estate_roles, audit_log to vento_app, vento_platform;
grant insert on estate_people, estate_roles, audit_log to vento_app, vento_platform;
grant insert on estates to vento_platform;
grant update (name) on estates to vento_app;
grant update (ended_at) on estate_roles to vento_app;
