-- One set of records for this app and the ERP beside it, when both use this database (the ERP's tables are in a schema
-- of their own, `erp`; whitelabel/README.md, "One database"). What the ERP saves is written here in the same
-- transaction. What's saved here is noted in suite.changes, and the ERP takes it within a second or two
-- (suite_shared/models/sync.py there). Without an ERP in suite.partners nothing is noted.
create schema if not exists suite;
comment on schema suite is 'What the app, the ERP and the B2B tools share in one database. Not served by the API.';
revoke all on schema suite from public;
grant usage on schema suite to service_role;

create table suite.partners (
    app text primary key check (app in ('erp', 'b2b')),
    company_id uuid not null references public.companies(id) on delete cascade,
    since timestamptz not null default now()
);
comment on table suite.partners is 'The apps in this database beside this one, and whose business each holds.';

create table suite.changes (
    id bigint generated always as identity primary key,
    company_id uuid references public.companies(id) on delete cascade,
    direction text not null default 'to_erp' check (direction in ('to_erp', 'from_erp')),
    table_name text not null,
    key text not null,
    op text not null default 'save' check (op in ('save', 'delete')),
    ver bigint not null default 1,
    tries integer not null default 0,
    error text,
    next_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    unique (direction, table_name, key)
);
comment on table suite.changes is 'Records saved in one app that the other hasn''t taken yet: one row each, gone once it''s taken. One with an error is tried again, further and further apart.';
create index changes_next_idx on suite.changes (next_at);
grant select, insert, update, delete on suite.partners, suite.changes to service_role;

-- note_change(): this table's own row. note_change('jobs', 'job_id'): the row it belongs to.
create function suite.note_change() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_table text := coalesce(tg_argv[0], tg_table_name);
  v_key text := r ->> coalesce(tg_argv[1], 'id');
begin
  -- The ERP's own write.
  if coalesce(current_setting('suite.from', true), '') = 'erp' then return null; end if;
  if v_key is null or not exists (select 1 from suite.partners p where p.app = 'erp' and p.company_id = (r ->> 'company_id')::uuid) then return null; end if;
  -- Only the time it was touched changed.
  if tg_op = 'UPDATE' and to_jsonb(new) - 'updated_at' = to_jsonb(old) - 'updated_at' then return null; end if;
  -- A business being deleted.
  if tg_op = 'DELETE' and not exists (select 1 from public.companies where id = (r ->> 'company_id')::uuid) then return null; end if;
  insert into suite.changes as c (company_id, table_name, key, op)
  values ((r ->> 'company_id')::uuid, v_table, v_key, case when tg_op = 'DELETE' and tg_nargs = 0 then 'delete' else 'save' end)
  on conflict (direction, table_name, key) do update
    set op = case when c.op = 'delete' then 'delete' else excluded.op end, ver = c.ver + 1, tries = 0, error = null, next_at = now();
  perform pg_notify('suite_changes', '');
  return null;
end $$;

create function suite.note_profile() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if coalesce(current_setting('suite.from', true), '') = 'erp' or to_jsonb(new) - 'updated_at' = to_jsonb(old) - 'updated_at' then return null; end if;
  insert into suite.changes as c (company_id, table_name, key)
  select m.company_id, 'memberships', m.user_id::text from public.memberships m join suite.partners p on p.app = 'erp' and p.company_id = m.company_id
  where m.user_id = new.user_id
  on conflict (direction, table_name, key) do update set ver = c.ver + 1, tries = 0, error = null, next_at = now();
  perform pg_notify('suite_changes', '');
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['clients', 'client_contacts', 'properties', 'services', 'suppliers', 'requests', 'quotes', 'jobs', 'visits', 'invoices',
                           'payments', 'expenses', 'purchase_orders', 'stock_locations', 'stock_moves', 'time_entries'] loop
    execute format('create trigger suite_shared after insert or update or delete on public.%I for each row execute function suite.note_change()', t);
  end loop;
  execute 'create trigger suite_shared after insert or update or delete on public.quote_line_items for each row execute function suite.note_change(''quotes'', ''quote_id'')';
  execute 'create trigger suite_shared after insert or update or delete on public.invoice_line_items for each row execute function suite.note_change(''invoices'', ''invoice_id'')';
  execute 'create trigger suite_shared after insert or update or delete on public.purchase_order_lines for each row execute function suite.note_change(''purchase_orders'', ''order_id'')';
  execute 'create trigger suite_shared after insert or update on public.memberships for each row execute function suite.note_change(''memberships'', ''user_id'')';
  execute 'create trigger suite_shared after update on public.profiles for each row execute function suite.note_profile()';
end $$;

-- Everything there already is, for an ERP that has just come into this database.
create function suite.note_everything(p_company uuid) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare t text;
begin
  foreach t in array array['memberships', 'suppliers', 'services', 'clients', 'properties', 'client_contacts', 'requests', 'quotes', 'jobs', 'visits', 'purchase_orders',
                           'invoices', 'payments', 'expenses', 'stock_locations', 'stock_moves', 'time_entries'] loop
    execute format('insert into suite.changes (company_id, table_name, key) select company_id, %L, %I::text from public.%I where company_id = $1 order by %I on conflict do nothing',
      t, case when t = 'memberships' then 'user_id' else 'id' end, t, case when t = 'stock_moves' then 'moved_at' else 'created_at' end) using p_company;
  end loop;
  perform pg_notify('suite_changes', '');
end $$;

-- An order's status after the ERP took parts in (private.purchase_order_refresh, which only Receive calls here).
create function suite.received(p_order uuid) returns void
    language sql security definer
    set search_path to ''
    as $$ select private.purchase_order_refresh(p_order) $$;

revoke all on all functions in schema suite from public;
grant execute on function suite.note_everything(uuid), suite.received(uuid) to service_role;
