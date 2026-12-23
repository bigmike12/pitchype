-- A creator's video of up to 20 MB as proof of work (design
-- docs/superpowers/specs/2026-12-22-media-uploads-design.md).
--
-- A video is a proof_files row, like a screenshot, so submit_work() takes it in
-- the file list it already has (submit_work is not changed). What changes is
-- around it:
--   - content type may be video/mp4 or video/quicktime, up to 20 MB (images stay 5 MB);
--   - a video is registered 'uploading' while the server checks it, and can't be
--     attached to a submission until it is 'ready';
--   - a video can only be attached to a submission (screenshots go elsewhere too);
--   - one video per submission;
--   - removed_at and expiry_notified_at serve the 90-day deletion (the row stays,
--     the stored object goes).
-- Paths: "<owner id>/incoming-<uuid>.mp4" while uploading, "<owner id>/<uuid>.mp4"
-- once ready, so a row can never point into someone else's folder.
-- Nothing here touches money, status or review clocks.

alter table public.proof_files drop constraint proof_files_content_type_check;
alter table public.proof_files add constraint proof_files_content_type_check
  check (content_type in ('image/webp', 'video/mp4', 'video/quicktime'));

alter table public.proof_files drop constraint proof_files_bytes_check;
alter table public.proof_files add constraint proof_files_bytes_check
  check (bytes between 1 and 20971520 and (content_type like 'video/%' or bytes <= 5242880));

alter table public.proof_files
  add column state text not null default 'ready' check (state in ('uploading', 'ready')),
  add column removed_at timestamptz,
  add column expiry_notified_at timestamptz;

alter table public.proof_files add constraint proof_files_video_shape check (
  (content_type not like 'video/%' and state = 'ready' and removed_at is null)
  or (content_type like 'video/%'
      and path ~ '^[0-9a-f-]{36}/(incoming-)?[0-9a-f-]{36}\.mp4$'
      and (state = 'uploading') = (path ~ '/incoming-'))
);

create unique index proof_files_one_video_per_submission on public.proof_files (submission_id)
  where content_type like 'video/%' and submission_id is not null;

-- A file that isn't finished can't be attached to anything, and a video can only
-- go on a submission (not a dispute statement, checkpoint evidence or click proof).
create function public.proof_files_attach_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  attached boolean := new.submission_id is not null or new.dispute_statement_id is not null
                      or new.checkpoint_evidence_id is not null or new.click_proof_id is not null;
begin
  -- Only when it is being attached (or inserted attached): the retention job
  -- later marks an attached video removed, which must be allowed.
  if attached and (new.state <> 'ready' or new.removed_at is not null)
     and (tg_op = 'INSERT'
          or (old.submission_id, old.dispute_statement_id, old.checkpoint_evidence_id, old.click_proof_id)
             is distinct from
             (new.submission_id, new.dispute_statement_id, new.checkpoint_evidence_id, new.click_proof_id)) then
    raise exception 'not_your_file' using errcode = 'P0001';
  end if;
  if new.content_type like 'video/%'
     and (new.dispute_statement_id is not null or new.checkpoint_evidence_id is not null
          or new.click_proof_id is not null) then
    raise exception 'proof_invalid' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger proof_files_attach_guard before insert or update on public.proof_files
  for each row execute function public.proof_files_attach_guard();

-- For the server ------------------------------------------------------------------------------------------

-- Registers a video that is about to be uploaded. At most 3 loose videos per
-- creator at a time, so an abandoned form can't pile up storage.
create function public.register_proof_video(owner uuid, path text, bytes integer)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  file uuid;
begin
  perform 1 from public.users u where u.id = owner for no key update;
  if (select count(*) from public.proof_files f
       where f.owner_id = owner and f.content_type like 'video/%'
         and f.submission_id is null and f.removed_at is null) >= 3 then
    raise exception 'too_many_uploads' using errcode = 'P0001';
  end if;
  if path is null or not starts_with(path, owner::text || '/') then
    raise exception 'proof_invalid' using errcode = 'P0001';
  end if;

  insert into public.proof_files (owner_id, path, content_type, bytes, state)
  values (owner, path, 'video/mp4', bytes, 'uploading')
  returning id into file;
  return file;
end;
$$;

-- The server has checked the stored video: it becomes ready under its final
-- path, with the kind its own bytes showed.
create function public.finish_proof_video(file_id uuid, owner uuid, path text, bytes integer, content_type text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.proof_files f
     set state = 'ready', path = finish_proof_video.path, bytes = finish_proof_video.bytes,
         content_type = finish_proof_video.content_type
   where f.id = file_id and f.owner_id = owner and f.content_type like 'video/%' and f.state = 'uploading'
     and f.submission_id is null;
  if not found then
    raise exception 'file_not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- Removes a video upload that couldn't be finished; returns its path (null when
-- there was nothing to remove). Only a row still uploading goes.
create function public.discard_proof_upload(file_id uuid, owner uuid)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.proof_files f
   where f.id = file_id and f.owner_id = owner and f.state = 'uploading' and f.submission_id is null
  returning f.path
$$;

revoke all on function public.register_proof_video(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.finish_proof_video(uuid, uuid, text, integer, text) from public, anon, authenticated;
revoke all on function public.discard_proof_upload(uuid, uuid) from public, anon, authenticated;
grant execute on function public.register_proof_video(uuid, text, integer) to service_role;
grant execute on function public.finish_proof_video(uuid, uuid, text, integer, text) to service_role;
grant execute on function public.discard_proof_upload(uuid, uuid) to service_role;
