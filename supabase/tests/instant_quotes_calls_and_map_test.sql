-- Database tests for 20261228000100_instant_quotes_calls_and_map.sql: a time booked for a quote its
-- client said yes to (once, never over another), where the crew is only while they're on the clock,
-- have read the notice and the business has it on, and who reads and writes door knocks and pictures.
-- Run with scripts/test-db.sh (plain Postgres + prelude.sql). Any failed check stops with an error.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null

create schema tiq;
grant usage on schema tiq to anon, authenticated, service_role;
create function tiq.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL: %', p_what; end if;
  raise notice 'ok - %', p_what;
end $$;
create function tiq.expect_error(p_sql text, p_what text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then raise notice 'ok - % (%)', p_what, sqlerrm; return; end;
  raise exception 'FAIL (expected an error): %', p_what;
end $$;
create function tiq.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
grant execute on all functions in schema tiq to anon, authenticated, service_role;

\set ora '0f1a0000-0000-0000-0000-000000000001'
\set carl '0f1a0000-0000-0000-0000-000000000002'
\set dana '0f1a0000-0000-0000-0000-000000000003'
insert into auth.users (id, email, raw_user_meta_data) values
  (:'ora', 'ora@instant.test', '{"full_name": "Ora Owner"}'), (:'carl', 'carl@instant.test', '{"full_name": "Carl Crew"}'), (:'dana', 'dana@instant.test', '{"full_name": "Dana Else"}');

begin;
set local role authenticated;
select tiq.as_user(:'ora');
select public.create_company('Instant Fences', 'general') as co \gset
select tiq.as_user(:'dana');
select public.create_company('Another Business', 'general') as other \gset
reset role;
insert into public.memberships (company_id, user_id, role) values (:'co', :'carl', 'field_crew');
insert into public.clients (company_id, display_name) values (:'co', 'Lee Lopez') returning id as lee \gset

-- A time for a signed quote: its job and first visit, once.
insert into public.quotes (company_id, client_id, title) values (:'co', :'lee', 'Fence') returning id as q1 \gset
insert into public.quote_line_items (company_id, quote_id, name, unit_price) values (:'co', :'q1', 'Fence', 900);
select tiq.expect_error(format('select public.book_quote_time(%L, %L, %L, %L)', :'co', :'q1', '2027-03-01 08:00+00', '2027-03-01 12:00+00'), 'a quote nobody said yes to takes no time');
update public.quotes set status = 'sent', sent_at = now() where id = :'q1';
update public.quotes set status = 'approved', approved_at = now() where id = :'q1';
select public.book_quote_time(:'co', :'q1', '2027-03-01 08:00+00', '2027-03-01 12:00+00') ->> 'visit_id' as v1 \gset
select tiq.check((select status = 'converted' from public.quotes where id = :'q1'), 'the quote became its job');
select tiq.check((select v.starts_at = '2027-03-01 08:00+00' and v.job_id is not null and v.kind = 'job' and v.time_fixed from public.visits v where v.id = :'v1'), 'its first visit is at the time picked');
select tiq.expect_error(format('select public.book_quote_time(%L, %L, %L, %L)', :'co', :'q1', '2027-03-02 08:00+00', '2027-03-02 12:00+00'), 'a second time for the same quote');

-- A range they accepted: a visit to measure, never over another booking.
insert into public.quotes (company_id, client_id, title) values (:'co', :'lee', 'Gate') returning id as q2 \gset
insert into public.quote_line_items (company_id, quote_id, name, unit_price) values (:'co', :'q2', 'Gate', 2000);
update public.quotes set status = 'sent', sent_at = now(), range_low = 1900, range_high = 2300, range_sent_at = now() where id = :'q2';
select tiq.expect_error(format('select public.book_quote_time(%L, %L, %L, %L)', :'co', :'q2', '2027-03-03 08:00+00', '2027-03-03 09:00+00'), 'a range nobody accepted takes no time');
select public.accept_hub_range(:'co', :'q2');
select tiq.expect_error(format('select public.book_quote_time(%L, %L, %L, %L)', :'co', :'q2', '2027-03-01 09:00+00', '2027-03-01 10:00+00'), 'a time something else has');
select public.book_quote_time(:'co', :'q2', '2027-03-01 12:00+00', '2027-03-01 13:00+00') ->> 'visit_id' as v2 \gset
select tiq.check((select kind = 'assessment' and quote_id = :'q2' and job_id is null from public.visits where id = :'v2'), 'a visit to measure for an accepted range');
select tiq.check((select status = 'sent' from public.quotes where id = :'q2'), 'its quote still waits for the exact price');
set local role authenticated;
select tiq.as_user(:'ora');
select tiq.expect_error(format('select public.book_quote_time(%L, %L, %L, %L)', :'co', :'q2', '2027-03-04 08:00+00', '2027-03-04 09:00+00'), 'nobody signed in books this way');

-- Where the crew is.
select tiq.as_user(:'carl');
select tiq.check(not public.share_location(:'co', 48.2, 17.1, 10), 'nothing shared while it''s off');
reset role;
update public.companies set settings = settings || '{"live_map": {"on": true}}' where id = :'co';
insert into public.time_entries (company_id, user_id, category, started_at) values (:'co', :'carl', 'other', now() - interval '1 hour') returning id as clock \gset
set local role authenticated;
select tiq.as_user(:'carl');
select tiq.check(not public.share_location(:'co', 48.2, 17.1, 10), 'nothing shared before the notice is read');
select public.acknowledge_worker_notices(:'co', '{live_location}');
select tiq.check(public.share_location(:'co', 48.2, 17.1, 10), 'on the clock, with the notice read: shared');
select tiq.check(public.share_location(:'co', 48.3, 17.2, 10) and (select count(*) = 1 from public.crew_locations), 'one row a person, the newest');
select tiq.expect_error(format('insert into public.crew_locations (company_id, user_id, lat, lng) values (%L, %L, 1, 1)', :'co', :'carl'), 'written only by share_location');
select tiq.as_user(:'ora');
select tiq.check((select count(*) = 1 from public.crew_locations where user_id = :'carl'), 'the owner sees it');
select tiq.as_user(:'dana');
select tiq.check((select count(*) = 0 from public.crew_locations), 'another business doesn''t');
reset role;
update public.crew_locations set at = now() - interval '31 minutes';
set local role authenticated;
select tiq.as_user(:'ora');
select tiq.check((select count(*) = 0 from public.crew_locations), 'one 30 minutes old isn''t shown');
select tiq.as_user(:'carl');
select tiq.check(public.share_location(:'co', 48.3, 17.2, 10), 'shared again');
reset role;
update public.time_entries set ended_at = now() where id = :'clock';
select tiq.check((select count(*) = 0 from public.crew_locations), 'off the clock: gone');
insert into public.time_entries (company_id, user_id, category, started_at) values (:'co', :'carl', 'other', now()) returning id as clock2 \gset
set local role authenticated;
select tiq.as_user(:'carl');
select public.share_location(:'co', 48.3, 17.2, 10);
reset role;
update public.companies set settings = settings || '{"live_map": {"on": false}}' where id = :'co';
select tiq.check((select count(*) = 0 from public.crew_locations), 'switched off: everyone''s is gone');
select tiq.check(private.field_settings('{"live_map": {"on": true}, "phone_line": {"ring": ["+421900000000"]}}') = '{"live_map": {"on": true}}', 'crews read whether it''s on, and not the phone line');

-- Doors and pictures: the people who sell.
set local role authenticated;
select tiq.as_user(:'ora');
insert into public.door_knocks (company_id, lat, lng, result) values (:'co', 48.2, 17.1, 'not_home') returning id as door \gset
select tiq.check((select user_id = :'ora' from public.door_knocks where id = :'door'), 'a door is kept with who knocked');
select tiq.as_user(:'carl');
select tiq.check((select count(*) = 0 from public.door_knocks), 'field crew don''t read doors');
select tiq.expect_error(format('insert into public.door_knocks (company_id, lat, lng, result) values (%L, 1, 1, %L)', :'co', 'sold'), 'nor add them');
select tiq.as_user(:'dana');
select tiq.expect_error(format('insert into public.door_knocks (company_id, lat, lng, result) values (%L, 1, 1, %L)', :'co', 'sold'), 'nor does another business');
reset role;
insert into public.finished_pictures (company_id, quote_id, before_path, after_path) values (:'co', :'q2', :'co' || '/plans/a.jpg', :'co' || '/plans/b.jpg') returning id as pic \gset
select tiq.expect_error(format('insert into public.finished_pictures (company_id, quote_id, before_path, after_path) values (%L, %L, %L, %L)', :'co', :'q2', :'other' || '/plans/a.jpg', :'co' || '/plans/b.jpg'), 'a picture of another business''s file');
set local role authenticated;
select tiq.as_user(:'ora');
select tiq.check((select not show_client from public.finished_pictures where id = :'pic'), 'a picture starts hidden from the client');
update public.finished_pictures set show_client = true where id = :'pic';
select tiq.expect_error(format('update public.finished_pictures set after_path = %L where id = %L', 'x', :'pic'), 'only whether it''s shown can change');
reset role;
rollback;
drop schema tiq cascade;
delete from auth.users where id in (:'ora', :'carl', :'dana');
