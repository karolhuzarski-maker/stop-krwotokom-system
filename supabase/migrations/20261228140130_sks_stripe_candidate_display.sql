-- Keep checkout names away from verified first/last names and all exam answers.
-- Deploy before enabling the payment link fields. No backfill from billing data.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '12s';

create schema sks_checkout;
revoke all on schema sks_checkout from public, anon, authenticated;
grant usage on schema sks_checkout to service_role;
create table sks_checkout.invitation_names (
  invitation_id uuid primary key references public.sks_exam_invitations(id) on delete cascade,
  individual_name text not null check (char_length(individual_name) between 1 and 180
    and individual_name !~ '[[:cntrl:]<>@]')
);
alter table sks_checkout.invitation_names enable row level security;
revoke all on sks_checkout.invitation_names from public, anon, authenticated, service_role;
grant insert on sks_checkout.invitation_names to service_role;
create policy checkout_from_worker on sks_checkout.invitation_names for insert to service_role with check (invitation_id is not null);

-- The existing registration owns all rules for payment review, deduplication
-- and queueing. Both writes use one transaction. Never rename an older invitation.
create function public.sks_register_exam_checkout(
  p_session text, p_email text, p_years integer, p_individual_name text
) returns jsonb language plpgsql security invoker set search_path = ''
as $checkout$
declare
  registered jsonb;
  full_name text := nullif(btrim(regexp_replace(p_individual_name,'[[:space:]]+',' ','g')),'');
begin
  registered := public.sks_register_exam_invitation(p_session, p_email, p_years);
  if registered->>'status' = 'queued' and char_length(full_name) between 1 and 180
     and full_name !~ '[[:cntrl:]<>@]' then
    insert into sks_checkout.invitation_names(invitation_id,individual_name)
      values ((registered->>'id')::uuid,full_name);
  end if;
  return registered;
end $checkout$;
revoke all on function public.sks_register_exam_checkout(text,text,integer,text) from public, anon, authenticated;
grant execute on function public.sks_register_exam_checkout(text,text,integer,text) to service_role;

-- Extend only the protected admin projection and its search. Keep the existing
-- authorization, pilot isolation, delivery status, grants and ordering.
do $patch$
declare
  src text := pg_get_functiondef('public.portal_admin_exam_overview(text)'::regprocedure);
  cols text := 'i.candidate_first,i.candidate_last,i.licence_years';
  joins text := 'from public.sks_exam_invitations i left join lateral';
  search text := 'or strpos(lower(i.candidate_first || '' '' || i.candidate_last),';
begin
  if strpos(src,'public.sks_exam_admin_email()')=0
     or strpos(src,'checkout_individual_name')>0
     or array_length(string_to_array(src,cols),1)<>2
     or array_length(string_to_array(src,joins),1)<>2
     or array_length(string_to_array(src,search),1)<>2 then
    raise exception 'Unexpected admin overview definition';
  end if;
  src := replace(src,cols,'i.candidate_first,i.candidate_last,cn.individual_name as checkout_individual_name,i.licence_years');
  src := replace(src,joins,$sql$from public.sks_exam_invitations i
      left join sks_checkout.invitation_names cn on cn.invitation_id=i.id and i.source='stripe'
        and i.started_at is null and i.candidate_first is null and i.candidate_last is null
      left join lateral$sql$);
  src := replace(src,search,$sql$or strpos(lower(cn.individual_name),lower(btrim(coalesce(p_email,''))))>0
        $sql$ || search);
  execute src;
end $patch$;
notify pgrst, 'reload schema';
commit;
