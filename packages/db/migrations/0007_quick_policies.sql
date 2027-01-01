-- The same rules about who can see what as in 0001, 0003 and 0006, in a form PostgreSQL plans quickly.
--
-- A policy that reads another table brings that table's policies with it. PostgreSQL plans them all
-- again for every query, even for a scope that isn't set, and that made each request about four
-- times slower. So these policies compare with a list from a function. PostgreSQL plans the
-- function once for each connection, and calls it at most once in a query, however many rows there
-- are. The functions run as the caller, so row-level security applies inside them too.
--
-- As before, each table's policies may read only tables further along, or a query would never end:
-- estates and management_companies, then management_appointments and company_members, then
-- company_estate_access, then estate_people. PostgreSQL no longer checks this for us.

-- This changes tables that every request uses. If one is busy, give up with nothing changed
-- instead of holding up every request behind us. Then run it again.
set local lock_timeout = '5s';

-- What a signed-in person is linked to.
create function my_person_ids() returns uuid[] language plpgsql stable
set search_path = pg_catalog, public, pg_temp as $$
begin
  return array(select id from estate_people where user_id = current_user_id());
end $$;
create function my_appointment_ids() returns uuid[] language plpgsql stable
set search_path = pg_catalog, public, pg_temp as $$
begin
  return array(select appointment_id from company_estate_access
               where person_id = any (my_person_ids()));
end $$;
create function my_company_ids() returns uuid[] language plpgsql stable
set search_path = pg_catalog, public, pg_temp as $$
begin
  return array(select company_id from company_members
               where user_id = current_user_id() and ended_at is null);
end $$;
-- A company person is a manager only while their access, the appointment it belongs to and their
-- place in the company are all current. It is never saved as a role.
create function manages_for_company(estate uuid, person uuid) returns boolean
language plpgsql stable set search_path = pg_catalog, public, pg_temp as $$
begin
  return exists (select 1 from company_estate_access x
                 join management_appointments a on a.id = x.appointment_id
                 join company_members m on m.id = x.member_id
                 where x.estate_id = estate and x.person_id = person
                   and x.ended_at is null and a.ended_at is null and m.ended_at is null);
end $$;
-- By a current role, a current home or their company.
create function my_estate_ids() returns uuid[] language plpgsql stable
set search_path = pg_catalog, public, pg_temp as $$
begin
  return array(
    select p.estate_id from estate_people p
    where p.user_id = current_user_id()
      and (exists (select 1 from estate_roles r
                   where r.estate_id = p.estate_id and r.person_id = p.id and r.ended_at is null)
        or exists (select 1 from occupancies o
                   where o.estate_id = p.estate_id and o.person_id = p.id
                     and is_current(o.starts_at, o.ends_at))
        or manages_for_company(p.estate_id, p.id)));
end $$;
-- Where the company is appointed now.
create function company_estate_ids() returns uuid[] language plpgsql stable
set search_path = pg_catalog, public, pg_temp as $$
begin
  return array(select estate_id from management_appointments
               where company_id = current_company_id() and ended_at is null);
end $$;
-- The companies an estate ever appointed, and the people they ever chose for it.
create function estate_company_ids() returns uuid[] language plpgsql stable
set search_path = pg_catalog, public, pg_temp as $$
begin
  return array(select company_id from management_appointments
               where estate_id = current_estate_id());
end $$;
create function estate_member_ids() returns uuid[] language plpgsql stable
set search_path = pg_catalog, public, pg_temp as $$
begin
  return array(select member_id from company_estate_access
               where estate_id = current_estate_id());
end $$;

alter policy this_company on estates
  using (current_estate_id() is null and current_company_id() is not null
         and id = any ((select company_estate_ids())::uuid[]));
alter policy own_links on estates
  using (current_user_id() is not null and id = any ((select my_estate_ids())::uuid[]));
alter policy this_estate on management_companies
  using (current_company_id() is null and current_estate_id() is not null
         and id = any ((select estate_company_ids())::uuid[]));
alter policy own_links on management_companies
  using (current_user_id() is not null and id = any ((select my_company_ids())::uuid[]));
alter policy this_estate on company_members
  using (current_company_id() is null and current_estate_id() is not null
         and id = any ((select estate_member_ids())::uuid[]));
alter policy own_links on management_appointments
  using (current_user_id() is not null and id = any ((select my_appointment_ids())::uuid[]));
alter policy own_links on estate_roles
  using (current_user_id() is not null and person_id = any ((select my_person_ids())::uuid[]));
alter policy own_links on occupancies
  using (current_user_id() is not null and person_id = any ((select my_person_ids())::uuid[]));
alter policy own_links on company_estate_access
  using (current_user_id() is not null and person_id = any ((select my_person_ids())::uuid[]));

-- Whether the company person acting is from the company that is set, and it is appointed there now.
create function company_acts_in(estate uuid) returns boolean language plpgsql stable
set search_path = pg_catalog, public, pg_temp as $$
begin
  return exists (select 1 from company_members m
                 where m.id = current_member_id() and m.company_id = current_company_id())
     and exists (select 1 from management_appointments a
                 where a.estate_id = estate and a.company_id = current_company_id()
                   and a.ended_at is null);
end $$;
alter policy app_acts_as_people on audit_log
  with check (
    (actor_kind = 'person' and current_company_id() is null)
    or (actor_kind = 'company' and actor_id = current_member_id()
        -- Only about itself, and only while it is there.
        and details ->> 'companyId' = current_company_id()::text
        and company_acts_in(estate_id)));
