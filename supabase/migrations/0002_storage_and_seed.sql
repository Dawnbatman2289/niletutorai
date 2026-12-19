-- Nile Archive Phase 1: Private Storage Bucket, App Settings & Course Seed

-- ============================================================================
-- 1. PRIVATE STORAGE BUCKET (course-files)
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'course-files',
  'course-files',
  false,
  15728640,
  array['application/pdf']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Allow authenticated users to upload ONLY into their own temp/{user_id}/ folder
drop policy if exists "course_files_temp_insert_own" on storage.objects;
create policy "course_files_temp_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'course-files'
    and (storage.foldername(name))[1] = 'temp'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- Allow authenticated users to update/delete their own temp uploads (needed for TUS resumable chunks)
drop policy if exists "course_files_temp_update_own" on storage.objects;
create policy "course_files_temp_update_own"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'course-files'
    and (storage.foldername(name))[1] = 'temp'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- Required by TUS HEAD/resume checks for the uploader's own temp objects only
drop policy if exists "course_files_temp_select_own" on storage.objects;
create policy "course_files_temp_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'course-files'
    and (storage.foldername(name))[1] = 'temp'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- Direct storage reads are denied to clients; downloads go through short-lived signed URLs
-- issued by the server after checking material visibility.

-- ============================================================================
-- 2. DEFAULT APP SETTINGS (Quotas & AI Kill Switch)
-- ============================================================================
insert into public.app_settings (key, value)
values
  ('ai_kill_switch', '{"enabled": true}'::jsonb),
  ('daily_user_quotas', '{"tutor": 40, "theory": 15, "cbt_gen": 3, "ocr_pages": 100}'::jsonb),
  ('global_daily_ceiling', '{"total_calls": 500}'::jsonb)
on conflict (key) do nothing;

-- ============================================================================
-- 3. COURSE SEED (Strictly verified 100L codes; titles left empty/editable)
-- ============================================================================
insert into public.courses (code, title, level, semester)
values
  ('CHM 101', '', 100, 'first'),
  ('CHM 107', '', 100, 'first'),
  ('GET 101', '', 100, 'first'),
  ('GST 111', '', 100, 'first'),
  ('MTH 101', '', 100, 'first'),
  ('MTH 103', '', 100, 'first'),
  ('PHY 101', '', 100, 'first'),
  ('PHY 103', '', 100, 'first'),
  ('PHY 107', '', 100, 'first')
on conflict (code) do nothing;
