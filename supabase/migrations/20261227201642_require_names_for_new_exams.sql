-- Enable only once the public page and Edge handler both accept names.
-- Already-issued invitations keep their legacy flag. No backfill or reset.
set local lock_timeout = '2s';
alter table public.sks_exam_invitations alter column candidate_name_required set default true;
