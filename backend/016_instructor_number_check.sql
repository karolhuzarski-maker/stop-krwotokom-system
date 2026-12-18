-- Exact public SKS-I check. No table access and no way to retrieve a name,
-- a credential code, a list, or the reason for an inactive result.
set local lock_timeout = '4s';
set local statement_timeout = '25s';

create schema sks_lookup;
revoke all on schema sks_lookup from public, anon, authenticated;
grant usage on schema sks_lookup to anon, authenticated;

-- A small, per-minute counter. Never store the entered number or a raw address.
create table sks_lookup.request_counts (
  bucket bigint not null,
  client_key bigint not null,
  hits integer not null,
  primary key (bucket,client_key)
);
alter table sks_lookup.request_counts enable row level security;
revoke all on sks_lookup.request_counts from public, anon, authenticated;
create policy no_direct_access on sks_lookup.request_counts for all
  to anon,authenticated using (false) with check (false);

-- The registry is private. This function can only answer a yes/no question.
create function sks_lookup.check_number(p_number text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  checked timestamptz := statement_timestamp();
  period bigint := floor(extract(epoch from checked)/60)::bigint;
  headers jsonb := coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
  viewer uuid := auth.uid();
  source_key text;
  approved boolean;
begin
  if p_number is null or octet_length(p_number) <> 14 or p_number !~ '^SKS-I-[0-9]{4}-[0-9]{3}$' then
    return '{"status":"invalid"}';
  end if;
  -- Public clients are anonymous. Apply the limit to them and to signed-in callers.
  source_key := case when viewer is not null then 'u:' || viewer::text
    else 'a:' || coalesce(nullif(headers->>'cf-connecting-ip',''),
      nullif(btrim(split_part(headers->>'x-forwarded-for',',',1)),''),'unknown') end;
  delete from sks_lookup.request_counts where bucket < period - 1;
  insert into sks_lookup.request_counts as c (bucket, client_key, hits)
    values (period, hashtextextended(source_key,period), 1)
    on conflict (bucket,client_key) do update set hits=c.hits+1 where c.hits<20;
  if not found then return '{"status":"limited"}'; end if;

  select exists (
    select 1 from public.instructor_access as i
    join public.sks_credentials as c using(user_id)
    where i.instructor_id = p_number
      and i.enabled and c.restriction is null and btrim(i.display_name) <> ''
      and i.valid_until >= (checked at time zone 'Europe/Warsaw')::date
  ) into approved;
  return jsonb_build_object('status',case when approved then 'active' else 'unconfirmed' end,
                            'checked_at',checked);
end $$;
revoke all on function sks_lookup.check_number(text) from public,anon,authenticated;
grant execute on function sks_lookup.check_number(text) to anon,authenticated;

create function public.sks_verify_instructor_number(p_number text)
returns jsonb language sql volatile security invoker set search_path = '' as $$
  select sks_lookup.check_number(p_number)
$$;
revoke all on function public.sks_verify_instructor_number(text) from public,anon,authenticated;
grant execute on function public.sks_verify_instructor_number(text) to anon,authenticated;
notify pgrst,'reload schema';
