import type pg from "pg";

/**
 * 1,000 homes with five people each, every one added by someone who has since stopped managing:
 * 20 managers by role, and 30 from a company that was replaced. 100 residents used to be guards.
 * Residents added half of the household members.
 * `client` must be the superuser, with triggers off.
 */
export async function addBigEstate(client: pg.Client, name: string) {
  const one = async (query: string, values: unknown[] = []): Promise<string> =>
    (await client.query(query, values)).rows[0].id;
  const prefix = `+2347${Math.floor(Math.random() * 90000 + 10000)}`;
  const estateId = await one(
    `insert into estates (name, state, management_type, trial_starts_on, trial_ends_on)
     values ($1, 'Lagos', 'association', '2026-01-01', '2026-01-31') returning id`,
    [name],
  );
  const people = `
    with u as (insert into users (phone) select $2 || lpad(n::text, 5, '0')
               from generate_series(0, 5050) n returning id, phone)
    insert into estate_people (estate_id, user_id, full_name, phone)
    select $1, id, 'Person ' || right(phone, 5)::int, phone from u`;
  await client.query(people, [estateId, prefix]);
  // Person 0 is the contact, 1 to 50 managed, and 51 to 5050 live here.
  const numbered = `numbered as materialized (
    select id, user_id, right(phone, 5)::int as n from estate_people where estate_id = $1)`;
  await client.query(
    `with ${numbered}
     insert into estate_roles (estate_id, person_id, role, started_at, ended_at)
     select $1, id, 'principal', now() - interval '400 days', null::timestamptz
       from numbered where n = 0
     union all select $1, id, 'manager', now() - interval '400 days', now() - interval '30 days'
       from numbered where n between 1 and 20
     union all select $1, id, 'guard', now() - interval '300 days', now() - interval '200 days'
       from numbered where n between 51 and 150`,
    [estateId],
  );
  const code = Array.from({ length: 8 }, () => "ABCDEFGH2345"[Math.floor(Math.random() * 12)]);
  const companyId = await one(
    "insert into management_companies (name, code) values ($1, $2) returning id",
    [`${name} Company`, code.join("")],
  );
  const appointmentId = await one(
    `insert into management_appointments (estate_id, company_id, started_at, ended_at)
     values ($1, $2, now() - interval '390 days', now() - interval '20 days') returning id`,
    [estateId, companyId],
  );
  await client.query(
    `with ${numbered}, members as (
       insert into company_members (company_id, user_id, full_name, is_admin, created_at)
       select $2, user_id, 'Colleague', false, now() - interval '395 days'
       from numbered where n between 21 and 50 returning id, user_id)
     insert into company_estate_access
       (estate_id, appointment_id, company_id, member_id, person_id, started_at)
     select $1, $3, $2, m.id, p.id, now() - interval '380 days'
     from members m join numbered p on p.user_id = m.user_id`,
    [estateId, companyId, appointmentId],
  );
  await client.query(
    `insert into homes (estate_id, label)
     select $1, 'House ' || n from generate_series(1, 1000) n`,
    [estateId],
  );
  const link = (kind: string, which: string, under: string) => `
    insert into occupancies
      (estate_id, home_id, person_id, kind, lives_here, under_id, starts_at, added_by, added_at,
       typed_name)
    select $1, h.id, p.id, '${kind}', true, ${under}, t.at, a.id, t.at,
           case when '${kind}' = 'household' and p.n > 3050 then 'Typed ' || p.n end
    from numbered p
    join homes h on h.estate_id = $1 and h.label = 'House ' || ((p.n - 51) % 1000 + 1)
    join numbered a on a.n = (p.n - 51) % 50 + 1
    cross join lateral (select now() - make_interval(days => 60 + p.n % 250) as at) t
    ${which}`;
  await client.query(`with ${numbered} ${link("owner", "where p.n between 51 and 1050", "null")}`, [
    estateId,
  ]);
  await client.query(
    `with ${numbered} ${link(
      "household",
      `join occupancies o on o.estate_id = $1 and o.home_id = h.id and o.kind = 'owner'
       where p.n > 1050`,
      "o.id",
    )}`,
    [estateId],
  );
  const contact = await client.query(
    "select user_id from estate_people where estate_id = $1 and phone = $2",
    [estateId, `${prefix}00000`],
  );
  return { estateId, userId: contact.rows[0].user_id as string };
}
