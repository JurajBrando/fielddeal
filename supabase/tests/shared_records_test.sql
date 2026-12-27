-- Database tests for 20261229000100_shared_records.sql and 20261229000200_management.sql: what's noted for the ERP
-- and what isn't, who opens Management, tasks that make and close themselves, all without the ERP or B2B here.
-- Run with scripts/test-db.sh (plain Postgres + prelude.sql). Any failed check stops with an error.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null

create schema tshr;
grant usage on schema tshr to anon, authenticated, service_role;
create function tshr.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL: %', p_what; end if;
  raise notice 'ok - %', p_what;
end $$;
create function tshr.expect_error(p_sql text, p_what text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then raise notice 'ok - % (%)', p_what, sqlerrm; return; end;
  raise exception 'FAIL (expected an error): %', p_what;
end $$;
create function tshr.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function tshr.waiting(p_key uuid) returns bigint language sql security definer as $$ select count(*) from suite.changes where key = p_key::text $$;
grant execute on all functions in schema tshr to anon, authenticated, service_role;

\set ora '0f1b0000-0000-0000-0000-000000000001'
\set carl '0f1b0000-0000-0000-0000-000000000002'
\set co '0f1b0000-0000-0000-0000-0000000000a1'
\set cli '0f1b0000-0000-0000-0000-0000000000c1'
\set inv '0f1b0000-0000-0000-0000-0000000000d1'
insert into auth.users (id, email, raw_user_meta_data) values (:'ora', 'ora@shared.test', '{"full_name": "Ora Owner"}'), (:'carl', 'carl@shared.test', '{"full_name": "Carl Crew"}');
insert into public.companies (id, name, slug) values (:'co', 'Shared Co', 'shared-co');
insert into public.memberships (company_id, user_id, role) values (:'co', :'ora', 'owner'), (:'co', :'carl', 'field_crew');

insert into public.clients (id, company_id, display_name, email) values (:'cli', :'co', 'Ann', 'ann@shared.test');
select tshr.check(tshr.waiting(:'cli') = 0, 'without an ERP nothing is noted');
insert into suite.partners (app, company_id) values ('erp', :'co');
update public.clients set phone = '1' where id = :'cli';
select tshr.check(tshr.waiting(:'cli') = 1, 'a change is noted for the ERP');
delete from suite.changes;
update public.clients set updated_at = now() where id = :'cli';
select tshr.check(tshr.waiting(:'cli') = 0, 'one that only touched it is not');
begin;
select set_config('suite.from', 'erp', true);
update public.clients set phone = '2' where id = :'cli';
select tshr.check(tshr.waiting(:'cli') = 0, 'nor is what the ERP wrote');
commit;
insert into public.invoices (id, company_id, client_id, issued_on, due_on) values (:'inv', :'co', :'cli', current_date - 40, current_date - 20);
insert into public.invoice_line_items (company_id, invoice_id, name, unit_price) values (:'co', :'inv', 'Work', 100);
update public.invoices set status = 'sent' where id = :'inv';
select tshr.check(tshr.waiting(:'inv') = 1, 'an invoice and its lines are one change');

begin;
select tshr.as_user(:'ora');
set local role authenticated;
select tshr.check(public.management_refresh(:'co') = 1, 'a late invoice makes a task');
select tshr.check((select title like 'Call Ann: invoice%20 days late' and app = 'fsm' from public.management_tasks), 'which says whom to call');
select tshr.check(jsonb_array_length(public.management_today(:'co') -> 'overdue') = 1 and (public.management_today(:'co') ->> 'erp')::boolean is false, 'Today lists it, with no ERP tables here');
select tshr.check((public.management_money(:'co') #>> '{owed,late}')::numeric = 100, 'Money counts it');
select tshr.check((public.management_customer(:'co', :'cli') #>> '{totals,owed}')::numeric = 100 and jsonb_array_length(public.management_customers(:'co', 'ann@') -> 'customers') = 1, 'and the customer''s page');
select tshr.expect_error(format('select suite.client_of(%L, true)', gen_random_uuid()), 'the shared part itself isn''t for people');
insert into public.payments (company_id, client_id, invoice_id, amount) values (:'co', :'cli', :'inv', 100);
select tshr.check(public.management_refresh(:'co') = 0, 'paid: nothing is left to do');
select tshr.check((select status = 'done' and closed_itself from public.management_tasks), 'the task closed itself');
insert into public.management_tasks (company_id, title) values (:'co', 'Order steel');
commit;
begin;
select tshr.as_user(:'carl');
set local role authenticated;
select tshr.check((select count(*) from public.management_tasks) = 0, 'the crew sees no tasks here');
select tshr.expect_error(format('select public.management_money(%L)', :'co'), 'nor the money');
select tshr.expect_error(format('select public.management_refresh(%L)', :'co'), 'nor makes tasks');
rollback;
delete from public.companies where id = :'co';
select tshr.check((select count(*) from suite.partners) = 0, 'a deleted business leaves nothing');
drop schema tshr cascade;
