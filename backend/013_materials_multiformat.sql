-- SKS: extend private instructor library to training materials in common formats.
-- Run AFTER 004_private_materials_admin.sql. No changes to read policy or other buckets.
-- Before uploading files >50 MB, set the project's global Storage limit to at least 100 MB (Pro or higher).
begin;
do $$
begin
  if not exists (select 1 from storage.buckets where id = 'instructor-materials' and public = false) then
    raise exception 'Missing private instructor-materials bucket; verify migration 004 first.';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'sk_read_private_materials') then
    raise exception 'Missing existing private library read policy; verify migration 004 first.';
  end if;
end $$;

-- Existing bucket only, explicitly private. Do not change global project settings.
update storage.buckets
set file_size_limit = 104857600,
    allowed_mime_types = array['application/pdf',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'application/vnd.oasis.opendocument.text',
      'application/vnd.oasis.opendocument.presentation',
      'application/vnd.oasis.opendocument.spreadsheet',
      'text/plain',
      'text/csv',
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/zip',
      'video/mp4',
      'video/webm',
      'audio/mpeg',
      'audio/wav']::text[]
where id = 'instructor-materials' and public = false;

drop policy if exists sk_admin_materials_insert on storage.objects;
create policy sk_admin_materials_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'instructor-materials'
    and (select public.portal_is_admin())
    and name ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,179}[.](pdf|pptx|ppt|docx|doc|xlsx|xls|odt|odp|ods|txt|csv|jpg|jpeg|png|webp|zip|mp4|webm|mp3|wav)$'
  );

drop policy if exists sk_admin_materials_update on storage.objects;
create policy sk_admin_materials_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'instructor-materials'
    and (select public.portal_is_admin())
  )
  with check (
    bucket_id = 'instructor-materials'
    and (select public.portal_is_admin())
    and name ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,179}[.](pdf|pptx|ppt|docx|doc|xlsx|xls|odt|odp|ods|txt|csv|jpg|jpeg|png|webp|zip|mp4|webm|mp3|wav)$'
  );
commit;

-- Verify bucket settings and read/write policies after applying:
select id, public, file_size_limit, allowed_mime_types
from storage.buckets where id = 'instructor-materials';
select policyname, cmd, roles, qual, with_check
from pg_policies where schemaname = 'storage' and tablename = 'objects'
and policyname in ('sk_read_private_materials','sk_admin_materials_insert','sk_admin_materials_update');
