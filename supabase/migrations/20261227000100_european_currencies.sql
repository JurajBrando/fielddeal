-- The currencies of Europe outside the euro, written with their own symbol wherever the database
-- writes an amount (a client's signed document, a notice): they'd have shown as "$". The app's twin
-- is moneyPrefix (packages/core/src/money.ts).
create or replace function private.money_prefix(p_currency text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case upper(btrim(coalesce(p_currency, ''))) when 'GBP' then '£' when 'EUR' then '€' when 'ZAR' then 'R '
    when 'CZK' then 'Kč ' when 'PLN' then 'zł ' when 'CHF' then 'CHF ' when 'DKK' then 'kr ' when 'NOK' then 'kr ' when 'SEK' then 'kr ' else '$' end
$$;
