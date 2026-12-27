-- B2B in the same database (its tables in the schema `b2b`), and Management: one page over this app, the ERP and B2B.
-- Neither of the others has to be here: what isn't is left out.

-- ------------------------------------------------------------------------------------------------
-- B2B's people and this app's customers
-- ------------------------------------------------------------------------------------------------
alter table suite.partners add column org uuid;
comment on column suite.partners.org is 'The business''s own workspace in the B2B tools. Its sample workspace is never shared.';

create table suite.people (
    person_id uuid primary key,
    client_id uuid not null references public.clients(id) on delete cascade,
    company_id uuid not null references public.companies(id) on delete cascade,
    created_at timestamptz not null default now()
);
comment on table suite.people is 'Which customer a person in B2B is, or works for.';
create index people_client_idx on suite.people (client_id);
grant select, insert, update, delete on suite.people to service_role;

create function suite.has(p_app text) returns boolean
    language sql stable security definer set search_path to ''
    as $$ select case p_app when 'erp' then to_regclass('erp.account_move') is not null and exists (select 1 from suite.partners where app = 'erp')
                            else to_regclass('b2b.crm_records') is not null and exists (select 1 from suite.partners where app = 'b2b' and org is not null) end $$;

-- The customer a B2B person is: found by email, then by the company's own domain, then made when asked.
create function suite.client_of(p_person uuid, p_make boolean default false) returns uuid
    language plpgsql security definer set search_path to ''
    as $$
declare p record; s record; v_client uuid; v_domain text; v_name text; v_guard text := coalesce(current_setting('suite.b2b', true), '');
begin
  select client_id into v_client from suite.people where person_id = p_person;
  if found then return v_client; end if;
  select * into s from suite.partners where app = 'b2b';
  execute 'select p.id, p.email, p.phone, p.title, coalesce(nullif(p.full_name, ''''), nullif(concat_ws('' '', p.first_name, p.last_name), '''')) as name, c.name as company, c.domain
             from b2b.people p left join b2b.companies c on c.id = p.company_id where p.id = $1 and p.organization_id = $2' into p using p_person, s.org;
  if p.id is null then return null; end if;
  if p.email is not null then
    select c.id into v_client from public.clients c where c.company_id = s.company_id and lower(c.email) = lower(p.email) order by c.created_at limit 1;
    if v_client is null then
      select k.client_id into v_client from public.client_contacts k where k.company_id = s.company_id and lower(k.email) = lower(p.email) order by k.created_at limit 1;
    end if;
  end if;
  v_domain := lower(nullif(p.domain, ''));
  perform set_config('suite.b2b', 'on', true);
  if v_client is null and v_domain is not null then
    select c.id into v_client from public.clients c where c.company_id = s.company_id and c.company_name is not null and split_part(lower(c.email), '@', 2) = v_domain order by c.created_at limit 1;
    if v_client is not null and p_make and p.name is not null then
      insert into public.client_contacts (company_id, client_id, name, email, phone, role) values (s.company_id, v_client, p.name, p.email, p.phone, p.title);
    end if;
  end if;
  if v_client is null and p_make then
    v_name := left(coalesce(nullif(p.company, ''), p.name, p.email, 'B2B'), 200);
    insert into public.clients (company_id, display_name, company_name, email, phone, status, lead_source)
    values (s.company_id, v_name, nullif(p.company, ''), p.email, p.phone, 'active', 'B2B') returning id into v_client;
    if nullif(p.company, '') is not null and p.name is not null then
      insert into public.client_contacts (company_id, client_id, name, email, phone, role, is_primary) values (s.company_id, v_client, p.name, p.email, p.phone, p.title, true);
    end if;
  end if;
  perform set_config('suite.b2b', v_guard, true);
  if v_client is not null then
    insert into suite.people (person_id, client_id, company_id) values (p_person, v_client, s.company_id) on conflict (person_id) do nothing;
  end if;
  return v_client;
end $$;

-- On b2b.people and b2b.crm_records (suite.join_b2b puts them there).
create function suite.person_saved() returns trigger
    language plpgsql security definer set search_path to ''
    as $$
declare v_client uuid;
begin
  if coalesce(current_setting('suite.b2b', true), '') = 'on' or new.organization_id is distinct from (select org from suite.partners where app = 'b2b') then return null; end if;
  begin
    v_client := suite.client_of(new.id);
    if v_client is not null and tg_op = 'UPDATE' then
      perform set_config('suite.b2b', 'on', true);
      update public.clients set email = new.email where id = v_client and new.email is distinct from old.email and lower(email) is not distinct from lower(old.email);
      update public.clients set phone = new.phone where id = v_client and new.phone is distinct from old.phone and phone is not distinct from old.phone;
      update public.client_contacts set email = new.email, phone = new.phone where client_id = v_client and lower(email) = lower(old.email) and (new.email, new.phone) is distinct from (old.email, old.phone);
      perform set_config('suite.b2b', '', true);
    end if;
  exception when others then
    perform set_config('suite.b2b', '', true);
    raise warning 'Person % wasn''t shared: %', new.id, sqlerrm;
  end;
  return null;
end $$;

create function suite.record_saved() returns trigger
    language plpgsql security definer set search_path to ''
    as $$
begin
  if new.organization_id is distinct from (select org from suite.partners where app = 'b2b') then return null; end if;
  if new.category_key = 'customer' then
    begin
      perform suite.client_of(new.person_id, true);
    exception when others then
      raise warning 'Customer % wasn''t made: %', new.person_id, sqlerrm;
    end;
  end if;
  return null;
end $$;

-- A customer with an email is a person in B2B too, so whoever writes from there sees they're a customer.
create function suite.client_saved() returns trigger
    language plpgsql security definer set search_path to ''
    as $$
declare s record; v_person uuid; v_domain text; v_firm uuid; v_name text;
begin
  if coalesce(current_setting('suite.b2b', true), '') = 'on' then return null; end if;
  select * into s from suite.partners where app = 'b2b' and company_id = new.company_id and org is not null;
  if not found or not suite.has('b2b') then return null; end if;
  if tg_op = 'UPDATE' and (new.email, new.phone, new.display_name, new.company_name) is not distinct from (old.email, old.phone, old.display_name, old.company_name) and exists (select 1 from suite.people where client_id = new.id) then return null; end if;
  begin
    perform set_config('suite.b2b', 'on', true);
    if tg_op = 'UPDATE' then
      execute 'update b2b.people p set email = case when lower(p.email) is not distinct from lower($2) then $3 else p.email end, phone = case when p.phone is not distinct from $4 then $5 else p.phone end, updated_at = now()
                 from suite.people l where l.person_id = p.id and l.client_id = $1 and (lower(p.email) is not distinct from lower($2) or p.phone is not distinct from $4)' using new.id, old.email, new.email, old.phone, new.phone;
    end if;
    if new.email is not null and new.email like '%_@_%' and not exists (select 1 from suite.people where client_id = new.id) then
      execute 'select id from b2b.people where organization_id = $1 and lower(email) = lower($2)' into v_person using s.org, new.email;
      if v_person is null then
        v_domain := split_part(lower(new.email), '@', 2);
        if new.company_name is not null then
          execute 'insert into b2b.companies (domain, name, source, organization_id) values ($1, $2, ''field_service'', $3) on conflict (organization_id, domain) do update set updated_at = now() returning id'
            into v_firm using v_domain, new.company_name, s.org;
        end if;
        select k.name into v_name from public.client_contacts k where k.client_id = new.id and k.is_primary limit 1;
        v_name := coalesce(v_name, new.display_name);
        execute 'insert into b2b.people (email, phone, full_name, first_name, last_name, company_id, source, organization_id) values ($1, $2, $3, $4, $5, $6, ''field_service'', $7) returning id'
          into v_person using new.email, new.phone, v_name, case when new.company_name is null then split_part(v_name, ' ', 1) end, case when new.company_name is null then nullif(substr(v_name, strpos(v_name || ' ', ' ') + 1), '') end, v_firm, s.org;
      end if;
      insert into suite.people (person_id, client_id, company_id) values (v_person, new.id, new.company_id) on conflict (person_id) do nothing;
    end if;
    perform set_config('suite.b2b', '', true);
  exception when others then
    perform set_config('suite.b2b', '', true);
    raise warning 'Customer % wasn''t shared with B2B: %', new.id, sqlerrm;
  end;
  return null;
end $$;
create trigger suite_b2b after insert or update on public.clients for each row execute function suite.client_saved();

-- Once, when B2B has come into this database: whose it is, its triggers, and what both already have.
create function suite.join_b2b(p_company uuid, p_org uuid) returns void
    language plpgsql security definer set search_path to ''
    as $$
declare r record;
begin
  insert into suite.partners (app, company_id, org) values ('b2b', p_company, p_org) on conflict (app) do update set company_id = excluded.company_id, org = excluded.org;
  execute 'drop trigger if exists suite_shared on b2b.people';
  execute 'create trigger suite_shared after insert or update on b2b.people for each row execute function suite.person_saved()';
  execute 'drop trigger if exists suite_shared on b2b.crm_records';
  execute 'create trigger suite_shared after insert or update of category_key on b2b.crm_records for each row execute function suite.record_saved()';
  for r in execute 'select id from b2b.people where organization_id = $1' using p_org loop perform suite.client_of(r.id); end loop;
  for r in execute 'select distinct person_id from b2b.crm_records where organization_id = $1 and category_key = ''customer''' using p_org loop perform suite.client_of(r.person_id, true); end loop;
  -- Each customer once through the trigger.
  update public.clients c set updated_at = now() where c.company_id = p_company and c.email is not null and not exists (select 1 from suite.people l where l.client_id = c.id);
end $$;

-- ------------------------------------------------------------------------------------------------
-- Tasks
-- ------------------------------------------------------------------------------------------------
create table public.management_tasks (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies(id) on delete cascade,
    title text not null check (length(btrim(title)) between 1 and 300),
    notes text check (length(notes) <= 4000),
    status text not null default 'todo' check (status in ('todo', 'doing', 'done')),
    due_on date,
    assigned_to uuid references auth.users(id) on delete set null,
    client_id uuid,
    app text not null default 'own' check (app in ('own', 'fsm', 'erp', 'b2b')),
    -- What a task made by itself is about: one for each, and closed when it's dealt with.
    about text check (length(about) <= 200),
    link text check (length(link) <= 300),
    closed_itself boolean not null default false,
    created_by uuid default auth.uid() references auth.users(id) on delete set null,
    done_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (company_id, about),
    foreign key (company_id, client_id) references public.clients(company_id, id) on delete set null (client_id)
);
comment on table public.management_tasks is 'Management''s one board of tasks: typed in, or made by itself from what happens in field service, the ERP and B2B (management_refresh).';
create index management_tasks_open_idx on public.management_tasks (company_id, status, due_on);
create trigger touch_updated_at before update on public.management_tasks for each row execute function private.touch_updated_at();
alter table public.management_tasks enable row level security;
create policy management_tasks_all on public.management_tasks for all to authenticated
  using (company_id = any ((select private.role_companies('{owner,admin}'::public.member_role[]))::uuid[]))
  with check (company_id = any ((select private.role_companies('{owner,admin}'::public.member_role[]))::uuid[]));
revoke all on public.management_tasks from anon, authenticated;
grant select, insert, delete on public.management_tasks to authenticated;
grant update (title, notes, status, due_on, assigned_to, client_id, done_at) on public.management_tasks to authenticated;
grant all on public.management_tasks to service_role;

create function private.management_done() returns trigger language plpgsql set search_path to '' as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then new.done_at := now(); elsif new.status <> 'done' then new.done_at := null; new.closed_itself := false; end if;
  return new;
end $$;
create trigger management_done before insert or update of status on public.management_tasks for each row execute function private.management_done();

create function private.manages(p_company uuid) returns void language plpgsql stable set search_path to '' as $$
begin
  if not private.has_role(p_company, '{owner,admin}') then raise exception 'Only owners and admins open Management' using errcode = '42501'; end if;
end $$;

-- Replies in B2B nobody has answered yet.
create function private.b2b_replies(p_company uuid) returns table (record_id uuid, person_id uuid, name text, company text, channel text, words text, at timestamptz, category text, client_id uuid)
    language plpgsql stable security definer set search_path to '' as $$
begin
  if not suite.has('b2b') then return; end if;
  return query execute $q$
    select r.id, p.id, coalesce(nullif(p.full_name, ''), nullif(concat_ws(' ', p.first_name, p.last_name), ''), p.email), c.name, m.channel, left(regexp_replace(m.body_text, '\s+', ' ', 'g'), 240), r.last_inbound_at, r.category_key, l.client_id
      from b2b.crm_records r
      join b2b.people p on p.id = r.person_id
      left join b2b.companies c on c.id = p.company_id
      left join suite.people l on l.person_id = p.id
      left join lateral (select x.channel, x.body_text from b2b.crm_conversation_messages x where x.person_id = p.id and x.direction = 'inbound' order by x.sent_at desc limit 1) m on true
     where r.organization_id = (select org from suite.partners where app = 'b2b' and company_id = $1)
       and r.last_inbound_at is not null and (r.last_outbound_at is null or r.last_outbound_at < r.last_inbound_at)
       and r.workflow_state <> 'closed' and r.category_key is distinct from 'not_interested'
     order by r.last_inbound_at desc limit 200 $q$ using p_company;
end $$;

-- Suppliers' bills in the ERP that aren't paid, and invoices from field service waiting to be posted there.
create function private.erp_bills(p_company uuid) returns table (id integer, number text, vendor text, due_on date, owed numeric)
    language plpgsql stable security definer set search_path to '' as $$
begin
  if not suite.has('erp') then return; end if;
  return query execute $q$
    select m.id, coalesce(nullif(m.ref, ''), m.name)::text, p.name::text, m.invoice_date_due, m.amount_residual
      from erp.account_move m left join erp.res_partner p on p.id = m.partner_id
     where m.move_type = 'in_invoice' and m.state = 'posted' and m.amount_residual > 0 and exists (select 1 from suite.partners where app = 'erp' and company_id = $1)
     order by m.invoice_date_due nulls last limit 200 $q$ using p_company;
end $$;

create function private.erp_drafts(p_company uuid) returns integer
    language plpgsql stable security definer set search_path to '' as $$
declare n integer := 0;
begin
  if suite.has('erp') and exists (select 1 from suite.partners where app = 'erp' and company_id = p_company) then
    execute 'select count(*) from erp.account_move where state = ''draft'' and suite_invoice_id is not null' into n;
  end if;
  return n;
end $$;

-- Makes the tasks that events ask for, and closes the ones that were dealt with. One deleted isn't made again: it's done, not gone (the page marks it done).
create function public.management_refresh(p_company uuid) returns integer
    language plpgsql security definer set search_path to '' as $$
declare v_today date; n integer;
begin
  if auth.uid() is not null then perform private.manages(p_company); end if;
  select (now() at time zone coalesce(timezone, 'UTC'))::date into v_today from public.companies where id = p_company;
  create temp table if not exists management_now (about text primary key, title text, app text, due_on date, client_id uuid, link text, notes text) on commit drop;
  truncate pg_temp.management_now;
  insert into pg_temp.management_now
  select 'invoice:' || i.id, 'Call ' || c.display_name || ': invoice ' || i.number || ' is ' || (v_today - i.due_on) || ' days late', 'fsm', v_today, c.id, '/invoices/' || i.id, null
    from public.invoices i join public.clients c on c.id = i.client_id where i.company_id = p_company and i.status = 'overdue' and i.due_on <= v_today - 7
  union all
  select 'quote-yes:' || q.id, 'Plan the work: ' || c.display_name || ' said yes to quote ' || q.number || ' (' || left(q.title, 120) || ')', 'fsm', coalesce(q.approved_at::date, v_today) + 1, c.id, '/quotes/' || q.id, null
    from public.quotes q join public.clients c on c.id = q.client_id where q.company_id = p_company and q.status = 'approved' and not q.is_template
     and not exists (select 1 from public.jobs j where j.quote_id = q.id)
  union all
  select 'quote-ask:' || q.id, 'Ask ' || c.display_name || ' about quote ' || q.number || ': sent ' || (v_today - q.sent_at::date) || ' days ago', 'fsm', v_today, c.id, '/quotes/' || q.id, null
    from public.quotes q join public.clients c on c.id = q.client_id where q.company_id = p_company and q.status = 'sent' and not q.is_template and q.sent_at < now() - interval '5 days'
  union all
  select 'request:' || r.id, 'Answer ' || c.display_name || ': ' || left(r.title, 160), 'fsm', r.created_at::date + 1, c.id, '/requests/' || r.id, null
    from public.requests r join public.clients c on c.id = r.client_id where r.company_id = p_company and r.status = 'new'
  union all
  select 'job-invoice:' || j.id, 'Send the invoice for ' || left(j.title, 120) || ' (' || c.display_name || ')', 'fsm', v_today, c.id, '/jobs/' || j.id, null
    from public.jobs j join public.clients c on c.id = j.client_id where j.company_id = p_company and j.status = 'requires_invoicing'
  union all
  select 'reply:' || r.record_id, 'Reply to ' || r.name || coalesce(' (' || r.company || ')', ''), 'b2b', r.at::date, r.client_id, '/b2b', r.words from private.b2b_replies(p_company) r
  union all
  select 'bill:' || b.id, 'Pay ' || coalesce(b.vendor, 'a bill') || coalesce(' ' || b.number, ''), 'erp', b.due_on, null, '/erp', null from private.erp_bills(p_company) b where b.due_on <= v_today + 7;
  if private.erp_drafts(p_company) > 0 then
    insert into pg_temp.management_now values ('erp-post', 'Check and post the invoices waiting in the ERP', 'erp', v_today, null, '/erp', null);
  end if;
  insert into public.management_tasks as t (company_id, title, app, due_on, client_id, link, notes, about, created_by)
  select p_company, left(title, 300), app, due_on, client_id, link, notes, about, null from pg_temp.management_now
  on conflict (company_id, about) do update set title = excluded.title, client_id = excluded.client_id, notes = coalesce(t.notes, excluded.notes),
      -- It came back after it was closed by itself.
      status = case when t.status = 'done' and t.closed_itself then 'todo' else t.status end
    where t.title is distinct from excluded.title or t.client_id is distinct from excluded.client_id or (t.status = 'done' and t.closed_itself);
  update public.management_tasks t set status = 'done', closed_itself = true
   where t.company_id = p_company and t.about is not null and t.status <> 'done' and not exists (select 1 from pg_temp.management_now x where x.about = t.about);
  select count(*) into n from public.management_tasks where company_id = p_company and status <> 'done';
  return n;
end $$;

-- ------------------------------------------------------------------------------------------------
-- What the pages show
-- ------------------------------------------------------------------------------------------------
create function public.management_today(p_company uuid) returns jsonb
    language plpgsql stable security definer set search_path to '' as $$
declare v_today date; v_tz text;
begin
  perform private.manages(p_company);
  select coalesce(timezone, 'UTC') into v_tz from public.companies where id = p_company;
  v_today := (now() at time zone v_tz)::date;
  return jsonb_build_object(
    'today', v_today, 'erp', suite.has('erp'), 'b2b', suite.has('b2b'),
    'visits', coalesce((select jsonb_agg(x order by x.starts_at nulls first, x.title) from (
        select v.id, v.title, v.starts_at, v.ends_at, v.status, v.job_id, c.id as client_id, c.display_name as client, concat_ws(', ', p.line1, p.city) as address,
               (select string_agg(pr.full_name, ', ' order by pr.full_name) from public.visit_assignees a join public.profiles pr on pr.user_id = a.user_id where a.visit_id = v.id) as crew
          from public.visits v left join public.jobs j on j.id = v.job_id left join public.requests r on r.id = v.request_id left join public.clients c on c.id = coalesce(j.client_id, r.client_id) left join public.properties p on p.id = v.property_id
         where v.company_id = p_company and v.scheduled_on = v_today and v.status <> 'cancelled' limit 100) x), '[]'),
    'overdue', coalesce((select jsonb_agg(x order by x.due_on) from (
        select i.id, i.number, i.due_on, v_today - i.due_on as days, i.balance_due, c.id as client_id, c.display_name as client from public.invoices i join public.clients c on c.id = i.client_id
         where i.company_id = p_company and i.balance_due > 0 and i.status in ('sent', 'partially_paid', 'overdue') and i.due_on < v_today order by i.due_on limit 100) x), '[]'),
    'quotes', coalesce((select jsonb_agg(x order by x.sent_at) from (
        select q.id, q.number, q.title, q.total, q.sent_at, q.status, c.id as client_id, c.display_name as client from public.quotes q join public.clients c on c.id = q.client_id
         where q.company_id = p_company and q.status in ('sent', 'changes_requested') and not q.is_template order by q.sent_at limit 100) x), '[]'),
    'requests', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select r.id, r.title, r.source, r.created_at, c.id as client_id, c.display_name as client from public.requests r join public.clients c on c.id = r.client_id
         where r.company_id = p_company and r.status = 'new' order by r.created_at desc limit 100) x), '[]'),
    'replies', coalesce((select jsonb_agg(x order by x.at desc) from private.b2b_replies(p_company) x), '[]'),
    'bills', coalesce((select jsonb_agg(x order by x.due_on) from private.erp_bills(p_company) x where x.due_on <= v_today + 7), '[]'),
    'drafts', private.erp_drafts(p_company),
    'waiting', (select count(*) from suite.changes where company_id = p_company and error is null),
    'problems', (select count(*) from suite.changes where company_id = p_company and error is not null));
end $$;

create function public.management_customers(p_company uuid, p_search text default null) returns jsonb
    language plpgsql stable security definer set search_path to '' as $$
declare s text := '%' || lower(replace(replace(btrim(coalesce(p_search, '')), '%', '\%'), '_', '\_')) || '%'; v_people jsonb := '[]';
begin
  perform private.manages(p_company);
  if suite.has('b2b') then
    -- People B2B is talking to who aren't customers yet.
    execute $q$ select coalesce(jsonb_agg(x order by x.last_at desc), '[]') from (
        select p.id, coalesce(nullif(p.full_name, ''), nullif(concat_ws(' ', p.first_name, p.last_name), ''), p.email) as name, c.name as company, p.email, r.category_key as category, r.last_interaction_at as last_at
          from b2b.crm_records r join b2b.people p on p.id = r.person_id left join b2b.companies c on c.id = p.company_id
         where r.organization_id = (select org from suite.partners where app = 'b2b' and company_id = $1) and not exists (select 1 from suite.people l where l.person_id = p.id)
           and lower(concat_ws(' ', p.full_name, p.email, c.name)) like $2 order by r.last_interaction_at desc nulls last limit 50) x $q$ into v_people using p_company, s;
  end if;
  return jsonb_build_object('people', v_people, 'customers', coalesce((select jsonb_agg(x order by x.last_at desc) from (
      select c.id, c.display_name as name, c.email, c.phone, c.status,
             coalesce((select sum(i.balance_due) from public.invoices i where i.client_id = c.id and i.status in ('sent', 'partially_paid', 'overdue')), 0) as owed,
             coalesce((select sum(i.total) from public.invoices i where i.client_id = c.id and i.status not in ('draft', 'void')), 0) as invoiced,
             (select count(*) from public.jobs j where j.client_id = c.id and j.status in ('active', 'requires_invoicing')) as jobs,
             greatest(c.created_at, (select max(q.updated_at) from public.quotes q where q.client_id = c.id), (select max(j.updated_at) from public.jobs j where j.client_id = c.id), (select max(i.updated_at) from public.invoices i where i.client_id = c.id)) as last_at,
             exists (select 1 from suite.people l where l.client_id = c.id) as in_b2b,
             exists (select 1 from suite.partners where app = 'erp' and company_id = p_company) and not exists (select 1 from suite.changes h where h.table_name = 'clients' and h.key = c.id::text) as in_erp
        from public.clients c where c.company_id = p_company and c.status <> 'archived' and lower(concat_ws(' ', c.display_name, c.company_name, c.email, c.phone, c.tax_ids ->> 'ico')) like s
       order by last_at desc limit 200) x), '[]'));
end $$;

-- Everything about one customer, in order: from the first email to the paid invoice.
create function public.management_customer(p_company uuid, p_client uuid) returns jsonb
    language plpgsql stable security definer set search_path to '' as $$
declare c record; v_events jsonb; v_b2b jsonb := '[]'; v_erp jsonb := '[]';
begin
  perform private.manages(p_company);
  select * into c from public.clients where id = p_client and company_id = p_company;
  if not found then raise exception 'Client not found' using errcode = 'P0002'; end if;
  if suite.has('b2b') then
    execute $q$
      with who as (select l.person_id from suite.people l where l.client_id = $1),
      e as (
        select m.sent_at as at, case when m.direction = 'inbound' then 'reply' else 'message' end as kind, m.channel as what, left(coalesce(nullif(m.subject, '') || ': ', '') || regexp_replace(m.body_text, '\s+', ' ', 'g'), 400) as words from b2b.crm_conversation_messages m where m.person_id in (select person_id from who)
        union all select o.sent_at, 'message', 'email', left(coalesce(o.subject, ''), 400) from b2b.outreach_emails o join b2b.outreach_leads w on w.id = o.lead_id where w.person_id in (select person_id from who) and o.sent_at is not null
        union all select s.started_at, 'call', 'phone', left(coalesce(s.disposition, s.status), 400) from b2b.call_sessions s where s.person_id in (select person_id from who) and s.started_at is not null
        union all select g.start_at, 'meeting', g.status, coalesce(g.outcome, '') from b2b.crm_meetings g where g.person_id in (select person_id from who))
      select coalesce(jsonb_agg(jsonb_build_object('at', at, 'app', 'b2b', 'kind', kind, 'what', what, 'words', words, 'link', '/b2b')), '[]') from (select * from e order by at desc limit 300) z $q$ into v_b2b using p_client;
  end if;
  if suite.has('erp') then
    execute $q$
      with p as (select res_id as id from erp.suite_link where table_name = 'clients' and key = $1::text),
      e as (
        select d.date_done at time zone 'UTC' as at, 'delivery' as kind, d.name as what, null::numeric as amount from erp.stock_picking d join erp.res_partner a on a.id = d.partner_id join erp.stock_picking_type t on t.id = d.picking_type_id
          where d.state = 'done' and t.code = 'outgoing' and (a.id in (select id from p) or a.commercial_partner_id in (select id from p))
        union all select m.create_date at time zone 'UTC', 'credit_note', m.name, m.amount_total from erp.account_move m where m.move_type = 'out_refund' and m.state = 'posted' and m.commercial_partner_id in (select id from p))
      select coalesce(jsonb_agg(jsonb_build_object('at', at, 'app', 'erp', 'kind', kind, 'what', what, 'amount', amount, 'link', '/erp')), '[]') from e $q$ into v_erp using p_client;
  end if;
  select coalesce(jsonb_agg(x), '[]') into v_events from (
    select c.created_at as at, 'fsm' as app, 'added' as kind, coalesce(c.lead_source, '') as what, null::text as words, null::numeric as amount, '/clients/' || c.id as link
    union all select r.created_at, 'fsm', 'request', r.title, left(r.details, 400), null, '/requests/' || r.id from public.requests r where r.client_id = c.id
    union all select q.created_at, 'fsm', 'quote', '#' || q.number, q.title, q.total, '/quotes/' || q.id from public.quotes q where q.client_id = c.id and q.sent_at is null
    union all select q.sent_at, 'fsm', 'quote_sent', '#' || q.number, q.title, q.total, '/quotes/' || q.id from public.quotes q where q.client_id = c.id and q.sent_at is not null
    union all select q.approved_at, 'fsm', 'quote_yes', '#' || q.number, q.title, q.total, '/quotes/' || q.id from public.quotes q where q.client_id = c.id and q.approved_at is not null
    union all select j.created_at, 'fsm', 'job', '#' || j.number, j.title, null, '/jobs/' || j.id from public.jobs j where j.client_id = c.id
    union all select coalesce(v.completed_at, v.starts_at, v.scheduled_on::timestamptz), 'fsm', case when v.status = 'completed' then 'visit_done' else 'visit' end, v.title, null, null, '/jobs/' || j.id from public.visits v join public.jobs j on j.id = v.job_id where j.client_id = c.id and v.status <> 'cancelled' and coalesce(v.starts_at, v.scheduled_on::timestamptz) is not null
    union all select coalesce(i.sent_at, i.created_at), 'fsm', 'invoice', '#' || i.number, i.subject, i.total, '/invoices/' || i.id from public.invoices i where i.client_id = c.id and i.status not in ('draft', 'void')
    union all select p.received_at, 'fsm', 'payment', p.method, p.notes, p.amount, case when p.invoice_id is not null then '/invoices/' || p.invoice_id end from public.payments p where p.client_id = c.id
    union all select m.created_at, 'fsm', case when m.direction = 'inbound' then 'reply' else 'message' end, m.channel, left(m.body, 400), null, '/messages' from public.messages m where m.client_id = c.id
  ) x where x.at is not null;
  return jsonb_build_object(
    'client', jsonb_build_object('id', c.id, 'name', c.display_name, 'company', c.company_name, 'email', c.email, 'phone', c.phone, 'status', c.status, 'since', c.created_at, 'ico', c.tax_ids ->> 'ico'),
    'totals', jsonb_build_object(
      'quoted', coalesce((select sum(total) from public.quotes where client_id = c.id and status in ('sent', 'changes_requested')), 0),
      'invoiced', coalesce((select sum(total) from public.invoices where client_id = c.id and status not in ('draft', 'void')), 0),
      'paid', coalesce((select sum(amount) from public.payments where client_id = c.id), 0),
      'owed', coalesce((select sum(balance_due) from public.invoices where client_id = c.id and status in ('sent', 'partially_paid', 'overdue')), 0),
      'costs', coalesce((select sum(e.amount) from public.expenses e join public.jobs j on j.id = e.job_id where j.client_id = c.id), 0)),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'due_on', t.due_on, 'app', t.app)) from public.management_tasks t where t.client_id = c.id and t.status <> 'done'), '[]'),
    'events', v_events || v_b2b || v_erp);
end $$;

-- A person B2B is talking to, made a customer.
create function public.management_make_customer(p_company uuid, p_person uuid) returns uuid
    language plpgsql security definer set search_path to '' as $$
begin
  perform private.manages(p_company);
  if not exists (select 1 from suite.partners where app = 'b2b' and company_id = p_company) then raise exception 'B2B isn''t in this database' using errcode = 'P0002'; end if;
  return suite.client_of(p_person, true);
end $$;

create function public.management_money(p_company uuid) returns jsonb
    language plpgsql stable security definer set search_path to '' as $$
declare v_today date; v_tz text; v_bank numeric; v_orders numeric; v_leads integer := 0;
begin
  perform private.manages(p_company);
  select coalesce(timezone, 'UTC') into v_tz from public.companies where id = p_company;
  v_today := (now() at time zone v_tz)::date;
  if suite.has('erp') and exists (select 1 from suite.partners where app = 'erp' and company_id = p_company) then
    execute $q$ select sum(l.balance) from erp.account_move_line l join erp.account_move m on m.id = l.move_id join erp.account_account a on a.id = l.account_id where m.state = 'posted' and a.account_type = 'asset_cash' $q$ into v_bank;
  end if;
  if suite.has('b2b') then
    execute $q$ select count(*) from b2b.crm_records r where r.organization_id = (select org from suite.partners where app = 'b2b' and company_id = $1) and r.workflow_state <> 'closed' and r.category_key = 'interested' $q$ into v_leads using p_company;
  end if;
  select coalesce(sum(l.quantity * coalesce(l.unit_cost, 0)), 0) into v_orders from public.purchase_orders o join public.purchase_order_lines l on l.order_id = o.id where o.company_id = p_company and o.status in ('sent', 'partial');
  return jsonb_build_object(
    'pipeline', jsonb_build_object(
      'leads', v_leads,
      'requests', (select count(*) from public.requests where company_id = p_company and status in ('new', 'assessment_scheduled', 'assessment_complete')),
      'drafts', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(total), 0)) from public.quotes where company_id = p_company and status = 'draft' and not is_template),
      'sent', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(total), 0)) from public.quotes where company_id = p_company and status in ('sent', 'changes_requested') and not is_template),
      'approved', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(total), 0)) from public.quotes q where company_id = p_company and status = 'approved' and not is_template and not exists (select 1 from public.jobs j where j.quote_id = q.id))),
    'work', coalesce((select jsonb_agg(x order by x.value desc) from (
        select j.id, j.number, j.title, c.display_name as client,
               coalesce((select sum(round(l.quantity * l.unit_price, 2)) from public.job_line_items l where l.job_id = j.id), 0) as value,
               coalesce((select sum(i.subtotal - i.discount_amount - i.credit_amount) from public.invoices i where i.job_id = j.id and i.status not in ('draft', 'void')), 0) as invoiced,
               coalesce((select sum(e.amount - coalesce(e.tax_amount, 0)) from public.expenses e where e.job_id = j.id), 0)
                 + coalesce((select sum(extract(epoch from coalesce(t.ended_at, now()) - t.started_at) / 3600 * coalesce(t.labor_rate, m.labor_rate, 0)) from public.time_entries t left join public.memberships m on m.user_id = t.user_id and m.company_id = t.company_id where t.job_id = j.id and t.category <> 'break'), 0) as costs
          from public.jobs j join public.clients c on c.id = j.client_id where j.company_id = p_company and j.status in ('active', 'requires_invoicing') limit 200) x), '[]'),
    'owed', jsonb_build_object(
      'total', coalesce((select sum(balance_due) from public.invoices where company_id = p_company and status in ('sent', 'partially_paid', 'overdue')), 0),
      'late', coalesce((select sum(balance_due) from public.invoices where company_id = p_company and status in ('sent', 'partially_paid', 'overdue') and due_on < v_today), 0),
      'late30', coalesce((select sum(balance_due) from public.invoices where company_id = p_company and status in ('sent', 'partially_paid', 'overdue') and due_on < v_today - 30), 0)),
    'bills', jsonb_build_object('total', coalesce((select sum(owed) from private.erp_bills(p_company)), 0), 'late', coalesce((select sum(owed) from private.erp_bills(p_company) where due_on < v_today), 0)),
    'orders', v_orders, 'bank', v_bank, 'erp', suite.has('erp'), 'b2b', suite.has('b2b'),
    'months', (select jsonb_agg(jsonb_build_object('month', d.m,
        'invoiced', coalesce((select sum(i.total) from public.invoices i where i.company_id = p_company and i.status not in ('draft', 'void') and date_trunc('month', i.issued_on) = d.m), 0),
        'paid', coalesce((select sum(p.amount) from public.payments p where p.company_id = p_company and date_trunc('month', p.received_at at time zone v_tz) = d.m), 0),
        'costs', coalesce((select sum(e.amount) from public.expenses e where e.company_id = p_company and date_trunc('month', e.incurred_on) = d.m), 0)) order by d.m)
      from (select generate_series(date_trunc('month', v_today) - interval '5 months', date_trunc('month', v_today), interval '1 month') as m) d));
end $$;

revoke all on all functions in schema suite from public;
grant execute on function suite.note_everything(uuid), suite.received(uuid), suite.has(text), suite.client_of(uuid, boolean) to service_role;
revoke all on function private.b2b_replies(uuid), private.erp_bills(uuid), private.erp_drafts(uuid) from public;
revoke all on function public.management_refresh(uuid), public.management_today(uuid), public.management_customers(uuid, text), public.management_customer(uuid, uuid), public.management_make_customer(uuid, uuid), public.management_money(uuid) from public, anon;
grant execute on function public.management_refresh(uuid), public.management_today(uuid), public.management_customers(uuid, text), public.management_customer(uuid, uuid), public.management_make_customer(uuid, uuid), public.management_money(uuid) to authenticated, service_role;
