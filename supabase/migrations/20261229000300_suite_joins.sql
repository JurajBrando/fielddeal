-- B2B joins by itself on a hosted instance: its server asks here as an owner comes over from the app, which is when
-- its workspace is made (apps in one database, whitelabel/README.md). scripts/suite-db.mjs lets only B2B's own role ask.
create function suite.join_me(p_org uuid) returns boolean
    language plpgsql security definer set search_path to ''
    as $$
declare v_company uuid;
begin
  -- Joined once: another workspace never takes its place.
  if exists (select 1 from suite.partners where app = 'b2b' and org is not null) then return true; end if;
  if p_org is null or to_regclass('b2b.crm_records') is null then return false; end if;
  select company_id into v_company from suite.partners where app = 'erp';
  if v_company is null then
    select id into v_company from public.companies where (select count(*) from public.companies) = 1;
  end if;
  if v_company is null then return false; end if;
  perform suite.join_b2b(v_company, p_org);
  return true;
end $$;
revoke all on function suite.join_me(uuid) from public;
