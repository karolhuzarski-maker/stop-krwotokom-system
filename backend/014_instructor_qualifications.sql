-- Optional, self-reported profile data. Run after 012. Keep licence fields read-only.
set local lock_timeout='4s';
set local statement_timeout='25s';

create table public.sks_instructor_qualifications (
  user_id uuid primary key references public.instructor_access(user_id) on delete cascade,
  kind text not null check (kind in ('Ratownik KPP','Ratownik medyczny','Pielęgniarka','Pielęgniarz','Inne')),
  custom_label text,
  constraint sks_qualification_label check (
    case when kind = 'Inne' then
      custom_label is not null and char_length(custom_label) between 1 and 100
      and custom_label = btrim(custom_label) and custom_label ~ '[[:alpha:]]'
      and custom_label !~ '[[:cntrl:]<>]'
    else custom_label is null end
  )
);
alter table public.sks_instructor_qualifications enable row level security;
revoke all on public.sks_instructor_qualifications from public, anon, authenticated;
grant select,insert,update,delete on public.sks_instructor_qualifications to authenticated;
create policy sks_qualification_own_active on public.sks_instructor_qualifications
  for all to authenticated
  using (user_id = (select auth.uid()) and (select public.portal_has_access()))
  with check (user_id = (select auth.uid()) and (select public.portal_has_access()));

-- Extend only the existing owner-checked registry. No user IDs or new public QR fields.
create or replace function public.portal_admin_credential_desk() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare desk jsonb:=public.portal_admin_instructor_desk(); rows_json jsonb;
begin
  perform public.sks_exam_admin_email();
  select coalesce(jsonb_agg(r.item || jsonb_build_object(
      'code',replace(c.code::text,'-',''),'status',coalesce(c.restriction,r.item->>'status'),
      'qualification',coalesce(q.custom_label,q.kind),
      'protected',p.user_id is not null) order by r.n),'[]'::jsonb)
    into rows_json
    from jsonb_array_elements(desk->'profiles') with ordinality as r(item,n)
    join public.instructor_access i on i.instructor_id=(r.item->>'instructor_id')
    left join public.sks_credentials c using(user_id)
    left join public.sks_instructor_qualifications q using(user_id)
    left join public.portal_admins p using(user_id);
  return jsonb_set(desk,'{profiles}',rows_json);
end $$;
revoke all on function public.portal_admin_credential_desk() from public,anon,authenticated;
grant execute on function public.portal_admin_credential_desk() to authenticated;
notify pgrst, 'reload schema';
