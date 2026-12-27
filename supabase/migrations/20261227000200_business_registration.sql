-- What a VAT invoice in Slovakia (and most of the EU) says beside the amounts: the customer's company
-- and tax numbers, the day the goods or work were supplied, and whether the customer accounts for the
-- tax (domestic reverse charge). The business's own numbers and bank account are in its settings
-- (settings.legal, core legal.ts).
alter table public.clients add column if not exists tax_ids jsonb not null default '{}'::jsonb;
alter table public.clients add constraint clients_tax_ids_check check (jsonb_typeof(tax_ids) = 'object' and length(tax_ids::text) <= 1000);
comment on column public.clients.tax_ids is 'ico, dic and ic_dph: printed on their invoices, and what an e-invoice is addressed by.';
alter table public.invoices add column if not exists supplied_on date;
comment on column public.invoices.supplied_on is 'The day of supply, when it isn''t the day of issue (null).';
alter table public.invoices add column if not exists reverse_charge boolean not null default false;
comment on column public.invoices.reverse_charge is 'The customer accounts for the VAT: no tax is charged, and the invoice says so.';

-- Runs before the totals are worked out (triggers fire in name order), so they come to no tax.
create or replace function private.invoice_reverse_charge() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.reverse_charge then new.tax_rate := 0; end if;
  return new;
end $$;
revoke all on function private.invoice_reverse_charge() from public;
create trigger domestic_reverse_charge before insert or update on public.invoices for each row execute function private.invoice_reverse_charge();

-- Slovak as a language people can choose, beside English and Spanish.
alter table public.profiles drop constraint if exists profiles_locale_check;
alter table public.profiles add constraint profiles_locale_check check (locale in ('en', 'es', 'sk'));
alter table public.clients drop constraint if exists clients_locale_check;
alter table public.clients add constraint clients_locale_check check (locale in ('en', 'es', 'sk'));
alter table public.companies drop constraint if exists companies_locale_check;
alter table public.companies add constraint companies_locale_check check (settings ->> 'locale' is null or settings ->> 'locale' in ('en', 'es', 'sk'));
