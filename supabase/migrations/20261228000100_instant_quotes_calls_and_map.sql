-- Prices drawn on a map by website visitors, a time picked right after saying yes to a quote,
-- calls on the business's own Twilio number, where the crew is while clocked in, door knocking,
-- and a picture of the finished result on a quote.

-- ---------------------------------------------------------------------------------------------
-- Calls on the business's Twilio number, beside Quo's.
-- ---------------------------------------------------------------------------------------------
alter table public.messages drop constraint messages_origin_check;
alter table public.messages add constraint messages_origin_check check (origin = any (array['quo', 'quo_import', 'twilio']));
comment on column public.messages.origin is 'Where a message came from when not through FieldDeal: quo (sent from the Quo app, or a call on the Quo number), quo_import (brought in from Quo''s history), twilio (a call on the business''s Twilio number). Null otherwise';

-- ---------------------------------------------------------------------------------------------
-- A time picked after saying yes to a quote (services/quoteTimes.ts).
-- ---------------------------------------------------------------------------------------------

-- Books the time a client picked for a quote they said yes to: a signed quote becomes its job, with
-- its first visit then; a price range they accepted gets the visit to measure and price it. One
-- step, one booking at a time per company, and never over something booked meanwhile (CBTKN) or a
-- second time for the same quote (CBONE). The server has checked that it's a time on offer.
create function public.book_quote_time(p_company uuid, p_quote uuid, p_starts timestamptz, p_ends timestamptz, p_crew uuid default null) returns jsonb
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  q public.quotes;
  v_job uuid;
  v_visit uuid;
  v_measuring boolean;
  v_day date;
begin
  -- The same lock a booking form takes, so two people picking one time on different pages can't both have it.
  select (p_starts at time zone coalesce(timezone, 'UTC'))::date into v_day from public.companies where id = p_company;
  perform pg_advisory_xact_lock(hashtextextended('online-booking-day:' || p_company::text || ':' || v_day::text, 0));
  select * into q from public.quotes where company_id = p_company and id = p_quote for update;
  if not found then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if q.change_order_for is not null or q.recurrence_rule is not null then
    raise exception 'This quote''s visits are scheduled another way.' using errcode = '22023';
  end if;
  v_measuring := q.status in ('sent', 'changes_requested') and q.range_accepted_at is not null and q.priced_on_site_at is null and q.exact_sent_at is null;
  if not v_measuring and q.status not in ('approved', 'converted') then
    raise exception 'This quote isn''t waiting for a time.' using errcode = '22023';
  end if;
  if p_crew is not null and not exists (select 1 from public.crews where id = p_crew and company_id = p_company) then
    raise exception 'That crew isn''t this company''s.' using errcode = '22023';
  end if;
  select id into v_job from public.jobs where company_id = p_company and quote_id = q.id order by created_at limit 1;
  if exists (
    select 1 from public.visits v
    where v.company_id = p_company and v.status not in ('cancelled', 'unscheduled')
      and (case when v_measuring then v.quote_id = q.id and v.kind = 'assessment' else v.job_id = v_job end)
  ) then
    raise exception 'A time is already booked.' using errcode = 'CBONE';
  end if;
  if exists (select 1 from public.booking_busy_times(p_company, p_crew, p_starts, p_ends)) then
    raise exception 'That time was just taken.' using errcode = 'CBTKN';
  end if;

  if v_measuring then
    insert into public.visits (company_id, request_id, quote_id, property_id, kind, title, starts_at, ends_at, status, crew_id, time_fixed)
    values (p_company, q.request_id, q.id, q.property_id, 'assessment', left('Measure: ' || q.title, 200), p_starts, p_ends, 'scheduled', p_crew, true)
    returning id into v_visit;
  else
    if q.status = 'approved' then v_job := public.convert_quote_to_job(q.id); end if;
    if v_job is null then raise exception 'This quote has no job.' using errcode = '22023'; end if;
    -- The job's own visit that waited for a day, else a new one.
    update public.visits set starts_at = p_starts, ends_at = p_ends, status = 'scheduled', crew_id = coalesce(p_crew, crew_id), time_fixed = true
    where id = (select id from public.visits where job_id = v_job and status = 'unscheduled' order by created_at limit 1)
    returning id into v_visit;
    if v_visit is null then
      insert into public.visits (company_id, job_id, property_id, kind, title, starts_at, ends_at, status, crew_id, time_fixed)
      values (p_company, v_job, q.property_id, 'job', left(q.title, 200), p_starts, p_ends, 'scheduled', p_crew, true)
      returning id into v_visit;
    end if;
  end if;
  return jsonb_build_object('visit_id', v_visit, 'job_id', v_job, 'client_id', q.client_id, 'request_id', q.request_id, 'title', q.title, 'measuring', v_measuring);
end $$;
revoke all on function public.book_quote_time(uuid, uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.book_quote_time(uuid, uuid, timestamptz, timestamptz, uuid) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Where the crew is, while they're on the clock (Settings → Company → settings.live_map).
-- ---------------------------------------------------------------------------------------------
alter table public.worker_notices drop constraint worker_notices_notice_check;
alter table public.worker_notices add constraint worker_notices_notice_check check (notice = any (array['clock_location', 'clock_at_property', 'live_location']));

create or replace function public.acknowledge_worker_notices(p_company uuid, p_notices text[], p_at timestamptz default null) returns jsonb
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null or not exists (
    select 1 from public.memberships m where m.company_id = p_company and m.user_id = v_user and m.active
  ) then
    raise exception 'You don''t have access to this company.' using errcode = '42501';
  end if;
  insert into public.worker_notices (company_id, user_id, notice, acknowledged_at)
  select p_company, v_user, n, least(coalesce(p_at, now()), now())
  from unnest(coalesce(p_notices, '{}')) as n
  where n in ('clock_location', 'clock_at_property', 'live_location')
  on conflict do nothing;
  return coalesce((select jsonb_object_agg(w.notice, w.acknowledged_at) from public.worker_notices w where w.company_id = p_company and w.user_id = v_user), '{}'::jsonb);
end $$;

create table public.crew_locations (
    company_id uuid not null references public.companies(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    lat double precision not null check (lat between -90 and 90),
    lng double precision not null check (lng between -180 and 180),
    accuracy_m integer check (accuracy_m >= 0),
    at timestamptz not null default now(),
    primary key (company_id, user_id)
);
comment on table public.crew_locations is 'The last place someone on the clock shared, one row a person and no history: written by share_location only, gone when their clock stops, and never shown once it''s 30 minutes old.';
alter table public.crew_locations enable row level security;
-- Whoever runs the day, and the person themselves. An old one is never read, whoever asks.
create policy crew_locations_read on public.crew_locations for select to authenticated
  using (at > now() - interval '30 minutes' and (user_id = (select auth.uid()) or company_id = any ((select private.role_companies('{owner,admin,office}'::public.member_role[]))::uuid[])));
create policy crew_locations_stop on public.crew_locations for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.crew_locations from anon, authenticated;
grant select, delete on public.crew_locations to authenticated;
grant all on public.crew_locations to service_role;

-- Whether this person's place may be shared now: the business has it on, they've read the notice,
-- and their clock is running, not on a break.
create function private.may_share_location(p_company uuid, p_user uuid) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$
  select coalesce((select c.settings -> 'live_map' ->> 'on' = 'true' from public.companies c where c.id = p_company), false)
     and exists (select 1 from public.memberships m where m.company_id = p_company and m.user_id = p_user and m.active)
     and exists (select 1 from public.worker_notices w where w.company_id = p_company and w.user_id = p_user and w.notice = 'live_location')
     and exists (select 1 from public.time_entries t where t.company_id = p_company and t.user_id = p_user and t.ended_at is null and t.category <> 'break')
$$;
revoke all on function private.may_share_location(uuid, uuid) from public;

create function public.share_location(p_company uuid, p_lat double precision, p_lng double precision, p_accuracy integer default null) returns boolean
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not private.may_share_location(p_company, v_user) then
    delete from public.crew_locations where company_id = p_company and user_id = v_user;
    return false;
  end if;
  insert into public.crew_locations (company_id, user_id, lat, lng, accuracy_m, at)
  values (p_company, v_user, p_lat, p_lng, least(greatest(p_accuracy, 0), 100000), now())
  on conflict (company_id, user_id) do update set lat = excluded.lat, lng = excluded.lng, accuracy_m = excluded.accuracy_m, at = now();
  return true;
end $$;
revoke all on function public.share_location(uuid, double precision, double precision, integer) from public, anon;
grant execute on function public.share_location(uuid, double precision, double precision, integer) to authenticated;

-- Off the clock or on a break: the place goes at once.
create function private.forget_location() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  t public.time_entries := coalesce(new, old);
begin
  if not private.may_share_location(t.company_id, t.user_id) then
    delete from public.crew_locations where company_id = t.company_id and user_id = t.user_id;
  end if;
  return null;
end $$;
create trigger forget_location after insert or update of ended_at, category or delete on public.time_entries for each row execute function private.forget_location();

-- Switched off: everyone's goes.
create function private.live_map_off() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if coalesce(new.settings -> 'live_map' ->> 'on', '') <> 'true' then
    delete from public.crew_locations where company_id = new.id;
  end if;
  return null;
end $$;
create trigger live_map_off after update of settings on public.companies for each row
  when (old.settings -> 'live_map' is distinct from new.settings -> 'live_map') execute function private.live_map_off();

-- ---------------------------------------------------------------------------------------------
-- Door knocking
-- ---------------------------------------------------------------------------------------------
create table public.door_knocks (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies(id) on delete cascade,
    user_id uuid default auth.uid() references auth.users(id) on delete set null,
    client_id uuid,
    lat double precision not null check (lat between -90 and 90),
    lng double precision not null check (lng between -180 and 180),
    address text check (char_length(address) <= 300),
    result text not null check (result = any (array['not_home', 'not_interested', 'come_back', 'interested', 'sold', 'do_not_knock'])),
    note text check (char_length(note) <= 1000),
    come_back_on date,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (company_id, id),
    foreign key (company_id, client_id) references public.clients(company_id, id) on delete set null (client_id)
);
comment on table public.door_knocks is 'Doors someone knocked on (Map → Doors): where, how it went, and the client it became.';
create index door_knocks_company_idx on public.door_knocks (company_id, created_at desc);
create index door_knocks_client_idx on public.door_knocks (company_id, client_id) where client_id is not null;
alter table public.door_knocks enable row level security;
create policy door_knocks_all on public.door_knocks for all to authenticated
  using (company_id = any ((select private.role_companies('{owner,admin,office,estimator}'::public.member_role[]))::uuid[]))
  with check (company_id = any ((select private.role_companies('{owner,admin,office,estimator}'::public.member_role[]))::uuid[]));
revoke all on public.door_knocks from anon, authenticated;
grant select, insert, update, delete on public.door_knocks to authenticated;
grant all on public.door_knocks to service_role;
create trigger touch_updated_at before update on public.door_knocks for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------------------------
-- The finished result, pictured (services/finishedPictures.ts)
-- ---------------------------------------------------------------------------------------------
create table public.finished_pictures (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies(id) on delete cascade,
    quote_id uuid not null,
    before_path text not null,
    after_path text not null,
    note text check (char_length(note) <= 1000),
    show_client boolean not null default false,
    created_by uuid default auth.uid() references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    unique (company_id, id),
    foreign key (company_id, quote_id) references public.quotes(company_id, id) on delete cascade,
    check (split_part(before_path, '/', 1) = company_id::text and split_part(after_path, '/', 1) = company_id::text)
);
comment on table public.finished_pictures is 'AI pictures of how a quoted job could look, made from a photo of the place. The client sees one only once show_client is on, always marked as an illustration.';
create index finished_pictures_quote_idx on public.finished_pictures (company_id, quote_id);
alter table public.finished_pictures enable row level security;
create policy finished_pictures_read on public.finished_pictures for select to authenticated
  using (company_id = any ((select private.role_companies('{owner,admin,office,estimator}'::public.member_role[]))::uuid[]));
create policy finished_pictures_show on public.finished_pictures for update to authenticated
  using (company_id = any ((select private.role_companies('{owner,admin,office,estimator}'::public.member_role[]))::uuid[]))
  with check (company_id = any ((select private.role_companies('{owner,admin,office,estimator}'::public.member_role[]))::uuid[]));
create policy finished_pictures_remove on public.finished_pictures for delete to authenticated
  using (company_id = any ((select private.role_companies('{owner,admin,office,estimator}'::public.member_role[]))::uuid[]));
revoke all on public.finished_pictures from anon, authenticated;
grant select, delete on public.finished_pictures to authenticated;
grant update (show_client) on public.finished_pictures to authenticated;
grant all on public.finished_pictures to service_role;

-- Crews read whether the live map is on, so their phone knows to ask them about it (core FIELD_SETTINGS).
create or replace function private.field_settings(p_settings jsonb) returns jsonb
    language sql immutable parallel safe
    set search_path to ''
    as $$
  select coalesce(jsonb_object_agg(e.key,
           case when e.key = any (array['team_chat', 'drive', 'marketing', 'paving_app', 'roofing_app', 'snow_app', 'inventory_app', 'careers', 'website'])
                then jsonb_build_object('enabled', case when jsonb_typeof(e.value) = 'object' then e.value -> 'enabled' end)
                when e.key = 'assistants'
                then jsonb_build_object('roles', case when jsonb_typeof(e.value) = 'object' then e.value -> 'roles' end)
                else e.value end), '{}')
  from jsonb_each(case when jsonb_typeof(p_settings) = 'object' then p_settings else '{}' end) e
  where e.key = any (array['clock', 'branding', 'working_hours', 'schedule', 'depot', 'arrival_window_min', 'maps', 'files',
                           'contact_messages', 'receipt_reading', 'live_map', 'assistants',
                           'team_chat', 'drive', 'marketing', 'paving_app', 'roofing_app', 'snow_app', 'inventory_app', 'careers', 'website'])
$$;
