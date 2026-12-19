-- Nile Archive Phase 1 Initial Schema & RLS
-- Ordered migration: tables, constraints, indexes, helper functions, and Row-Level Security.

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. PROFILES
-- ============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  matric_no text,
  department text not null default '',
  level integer check (level is null or level in (100, 200, 300, 400, 500, 600)),
  role text not null default 'student' check (role in ('student', 'moderator', 'admin')),
  confirmed_18_plus boolean not null default false,
  confirmed_18_plus_at timestamptz,
  privacy_accepted_at timestamptz,
  ai_notice_accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- HELPER ROLE FUNCTIONS (SECURITY DEFINER to avoid recursive RLS evaluation)
-- ============================================================================
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.is_moderator_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() in ('moderator', 'admin'), false);
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() = 'admin', false);
$$;

-- Prevent clients from changing their own role or unsetting 18+ timestamp inconsistently
create or replace function public.guard_profile_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Allow privileged secret-key/service_role or postgres admin scripts
  if current_setting('role', true) in ('service_role', 'postgres', 'supabase_admin') then
    if new.confirmed_18_plus = true and new.confirmed_18_plus_at is null then
      new.confirmed_18_plus_at := now();
    end if;
    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.role := 'student';
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role and not public.is_admin() then
      raise exception 'Only administrators can change user roles';
    end if;
  end if;

  if new.confirmed_18_plus = true and new.confirmed_18_plus_at is null then
    new.confirmed_18_plus_at := now();
  elsif new.confirmed_18_plus = false then
    new.confirmed_18_plus_at := null;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_changes on public.profiles;
create trigger trg_guard_profile_changes
  before insert or update on public.profiles
  for each row execute function public.guard_profile_changes();

-- Auto-create profile row when a new auth user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================================
-- 2. COURSES
-- ============================================================================
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null default '',
  level integer not null check (level in (100, 200, 300, 400, 500, 600)),
  semester text check (semester is null or semester in ('first', 'second')),
  created_at timestamptz not null default now()
);

create index if not exists idx_courses_level on public.courses(level);

-- ============================================================================
-- 3. FILES & 4. FILE PAGES
-- ============================================================================
create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  sha256 text not null unique check (sha256 ~ '^[a-f0-9]{64}$'),
  storage_path text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 15728640),
  page_count integer not null default 0 check (page_count >= 0 and page_count <= 200),
  status text not null default 'uploaded' check (status in ('uploaded', 'extracting', 'ready', 'failed')),
  failure_reason text,
  next_page_to_process integer not null default 1 check (next_page_to_process >= 1),
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.file_pages (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.files(id) on delete cascade,
  page_number integer not null check (page_number >= 1),
  text text not null default '',
  method text not null default 'text' check (method in ('text', 'ocr')),
  search_vector tsvector generated always as (to_tsvector('english', coalesce(text, ''))) stored,
  created_at timestamptz not null default now(),
  unique (file_id, page_number)
);

create index if not exists idx_file_pages_file_id on public.file_pages(file_id, page_number);
create index if not exists idx_file_pages_search on public.file_pages using gin(search_vector);

-- ============================================================================
-- 5. MATERIALS (links a course to a deduplicated file)
-- ============================================================================
create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  file_id uuid not null references public.files(id) on delete restrict,
  uploaded_by uuid references public.profiles(id) on delete set null,
  title text not null check (char_length(trim(title)) between 2 and 200),
  material_type text not null check (material_type in ('lecture_slide', 'past_question', 'handout')),
  approval_status text not null default 'pending' check (approval_status in ('pending', 'approved', 'rejected')),
  rejection_reason text,
  rights_confirmed_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (course_id, file_id)
);

create index if not exists idx_materials_course on public.materials(course_id, approval_status);
create index if not exists idx_materials_file on public.materials(file_id);
create index if not exists idx_materials_uploader on public.materials(uploaded_by);

-- Helper function: can current user see a given file?
create or replace function public.can_view_file(target_file_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.materials m
    where m.file_id = target_file_id
      and (
        m.approval_status = 'approved'
        or m.uploaded_by = auth.uid()
        or public.is_moderator_or_admin()
      )
  );
$$;

-- ============================================================================
-- 6. QUESTIONS & 7. QUESTION KEYS
-- ============================================================================
create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.files(id) on delete cascade,
  type text not null check (type in ('mcq', 'theory')),
  prompt text not null,
  options jsonb,
  topic text not null,
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  page_ref integer not null check (page_ref >= 1),
  status text not null default 'active' check (status in ('active', 'retired')),
  content_hash text not null,
  created_at timestamptz not null default now(),
  unique (file_id, content_hash)
);

create index if not exists idx_questions_file_status on public.questions(file_id, type, status);

create table if not exists public.question_keys (
  question_id uuid primary key references public.questions(id) on delete cascade,
  correct_option_id text,
  explanation text not null,
  source_quote text not null,
  rubric jsonb,
  model_answer text,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 8. GENERATION JOBS
-- ============================================================================
create table if not exists public.generation_jobs (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.files(id) on delete cascade,
  type text not null check (type in ('mcq', 'theory', 'ocr')),
  status text not null default 'running' check (status in ('running', 'completed', 'failed')),
  requested_by uuid references public.profiles(id) on delete set null,
  error_message text,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

create unique index if not exists idx_generation_jobs_one_running
  on public.generation_jobs(file_id, type)
  where status = 'running';

-- ============================================================================
-- 9. EXAM ATTEMPTS & 10. THEORY ATTEMPTS
-- ============================================================================
create table if not exists public.exam_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  question_ids jsonb not null,
  option_orders jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  submitted_at timestamptz,
  is_late_sync boolean not null default false,
  answers jsonb not null default '{}'::jsonb,
  score integer,
  total_questions integer not null check (total_questions > 0),
  weak_topics jsonb,
  status text not null default 'in_progress' check (status in ('in_progress', 'submitted', 'expired')),
  created_at timestamptz not null default now()
);

create index if not exists idx_exam_attempts_user on public.exam_attempts(user_id, created_at desc);

create table if not exists public.theory_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  answer_text text not null check (char_length(answer_text) <= 4000),
  score numeric(6,2) not null,
  max_score numeric(6,2) not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_theory_attempts_user on public.theory_attempts(user_id, created_at desc);

-- ============================================================================
-- 11. TUTOR SESSIONS & 12. TUTOR MESSAGES
-- ============================================================================
create table if not exists public.tutor_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  file_ids uuid[] not null,
  title text not null default 'Study Session',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tutor_sessions_user on public.tutor_sessions(user_id, updated_at desc);

create table if not exists public.tutor_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.tutor_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  citations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_tutor_messages_session on public.tutor_messages(session_id, created_at asc);

-- ============================================================================
-- 13. AI USAGE, 14. REPORTS & OPERATIONAL TABLES
-- ============================================================================
create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  endpoint text not null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  units integer not null default 1,
  status text not null default 'success' check (status in ('success', 'error', 'quota_blocked')),
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_usage_created on public.ai_usage(created_at desc);
create index if not exists idx_ai_usage_user_endpoint on public.ai_usage(user_id, endpoint, created_at desc);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('material', 'question', 'tutor_message', 'theory_attempt')),
  target_id uuid not null,
  reason text not null check (char_length(trim(reason)) between 3 and 1000),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_reports_status on public.reports(status, created_at desc);

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.daily_quota_counters (
  day date not null,
  scope text not null check (scope in ('user', 'global')),
  user_id uuid not null default '00000000-0000-0000-0000-000000000000'::uuid,
  endpoint text not null,
  used_count integer not null default 0 check (used_count >= 0),
  primary key (day, scope, user_id, endpoint)
);

create table if not exists public.upload_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  expected_sha256 text not null check (expected_sha256 ~ '^[a-f0-9]{64}$'),
  temp_path text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 15728640),
  title text not null,
  material_type text not null check (material_type in ('lecture_slide', 'past_question', 'handout')),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- ATOMIC QUOTA ENFORCEMENT FUNCTION
-- ============================================================================
create or replace function public.consume_ai_quota(
  p_user_id uuid,
  p_endpoint text,
  p_units integer default 1
)
returns table (
  allowed boolean,
  reason text,
  remaining integer,
  daily_limit integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_ai_enabled boolean := true;
  v_user_limits jsonb;
  v_global_ceiling integer := 500;
  v_user_limit integer;
  v_new_user_count integer;
  v_new_global_count integer;
  v_confirmed boolean := false;
begin
  if p_units is null or p_units < 1 then
    return query select false, 'invalid_units'::text, 0, 0;
    return;
  end if;

  -- Check 18+ confirmation gate
  select confirmed_18_plus into v_confirmed
  from public.profiles
  where id = p_user_id;

  if not coalesce(v_confirmed, false) then
    return query select false, 'adult_confirmation_required'::text, 0, 0;
    return;
  end if;

  -- Read kill switch & limits
  select coalesce((value ->> 'enabled')::boolean, true)
  into v_ai_enabled
  from public.app_settings
  where key = 'ai_kill_switch';

  if not coalesce(v_ai_enabled, true) then
    return query select false, 'ai_disabled'::text, 0, 0;
    return;
  end if;

  select value into v_user_limits
  from public.app_settings
  where key = 'daily_user_quotas';

  v_user_limit := coalesce((v_user_limits ->> p_endpoint)::integer, 0);
  if v_user_limit <= 0 then
    return query select false, 'unknown_endpoint'::text, 0, 0;
    return;
  end if;

  select coalesce((value ->> 'total_calls')::integer, 500)
  into v_global_ceiling
  from public.app_settings
  where key = 'global_daily_ceiling';

  -- Serialize checks for this user+endpoint and global ceiling using advisory transaction locks
  perform pg_advisory_xact_lock(hashtext('quota_user:' || p_user_id::text || ':' || p_endpoint));
  perform pg_advisory_xact_lock(hashtext('quota_global:' || v_today::text));

  -- Upsert & test user quota
  insert into public.daily_quota_counters (day, scope, user_id, endpoint, used_count)
  values (v_today, 'user', p_user_id, p_endpoint, 0)
  on conflict (day, scope, user_id, endpoint) do nothing;

  select used_count + p_units into v_new_user_count
  from public.daily_quota_counters
  where day = v_today and scope = 'user' and user_id = p_user_id and endpoint = p_endpoint;

  if v_new_user_count > v_user_limit then
    return query select false, 'user_quota_exceeded'::text, greatest(0, v_user_limit - (v_new_user_count - p_units)), v_user_limit;
    return;
  end if;

  -- Upsert & test global daily ceiling
  insert into public.daily_quota_counters (day, scope, user_id, endpoint, used_count)
  values (v_today, 'global', '00000000-0000-0000-0000-000000000000'::uuid, 'all', 0)
  on conflict (day, scope, user_id, endpoint) do nothing;

  select used_count + p_units into v_new_global_count
  from public.daily_quota_counters
  where day = v_today and scope = 'global' and user_id = '00000000-0000-0000-0000-000000000000'::uuid and endpoint = 'all';

  if v_new_global_count > v_global_ceiling then
    return query select false, 'global_quota_exceeded'::text, 0, v_user_limit;
    return;
  end if;

  -- Commit increments
  update public.daily_quota_counters
  set used_count = v_new_user_count
  where day = v_today and scope = 'user' and user_id = p_user_id and endpoint = p_endpoint;

  update public.daily_quota_counters
  set used_count = v_new_global_count
  where day = v_today and scope = 'global' and user_id = '00000000-0000-0000-0000-000000000000'::uuid and endpoint = 'all';

  return query select true, 'ok'::text, (v_user_limit - v_new_user_count), v_user_limit;
end;
$$;

-- ============================================================================
-- ENABLE RLS ON EVERY TABLE & DEFINE STRICT POLICIES
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.courses enable row level security;
alter table public.files enable row level security;
alter table public.file_pages enable row level security;
alter table public.materials enable row level security;
alter table public.questions enable row level security;
alter table public.question_keys enable row level security;
alter table public.generation_jobs enable row level security;
alter table public.exam_attempts enable row level security;
alter table public.theory_attempts enable row level security;
alter table public.tutor_sessions enable row level security;
alter table public.tutor_messages enable row level security;
alter table public.ai_usage enable row level security;
alter table public.reports enable row level security;
alter table public.app_settings enable row level security;
alter table public.daily_quota_counters enable row level security;
alter table public.upload_sessions enable row level security;

-- Revoke client access completely from server-only tables
revoke all on public.question_keys from anon, authenticated;
revoke all on public.generation_jobs from anon, authenticated;
revoke all on public.ai_usage from anon, authenticated;
revoke all on public.app_settings from anon, authenticated;
revoke all on public.daily_quota_counters from anon, authenticated;
revoke all on public.upload_sessions from anon, authenticated;

-- PROFILES policies
create policy "profiles_select_own_or_mod"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id or public.is_moderator_or_admin());

create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id and role = 'student');

create policy "profiles_update_own_or_admin"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id or public.is_admin())
  with check (auth.uid() = id or public.is_admin());

-- COURSES policies
create policy "courses_select_authenticated"
  on public.courses for select
  to authenticated
  using (true);

create policy "courses_admin_write"
  on public.courses for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- FILES policies (read only if linked material is visible)
create policy "files_select_visible"
  on public.files for select
  to authenticated
  using (public.can_view_file(id));

-- FILE_PAGES policies (read only if linked material is visible)
create policy "file_pages_select_visible"
  on public.file_pages for select
  to authenticated
  using (public.can_view_file(file_id));

-- MATERIALS policies
create policy "materials_select_visible"
  on public.materials for select
  to authenticated
  using (
    approval_status = 'approved'
    or uploaded_by = auth.uid()
    or public.is_moderator_or_admin()
  );

-- QUESTIONS policies (active questions for visible files; mods see retired too)
create policy "questions_select_visible"
  on public.questions for select
  to authenticated
  using (
    public.can_view_file(file_id)
    and (status = 'active' or public.is_moderator_or_admin())
  );

-- EXAM_ATTEMPTS & THEORY_ATTEMPTS (own read only; server writes)
create policy "exam_attempts_select_own"
  on public.exam_attempts for select
  to authenticated
  using (auth.uid() = user_id);

create policy "theory_attempts_select_own"
  on public.theory_attempts for select
  to authenticated
  using (auth.uid() = user_id);

-- TUTOR_SESSIONS (own CRUD)
create policy "tutor_sessions_own_all"
  on public.tutor_sessions for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- TUTOR_MESSAGES (own CRUD, verified against owned session)
create policy "tutor_messages_own_all"
  on public.tutor_messages for all
  to authenticated
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.tutor_sessions s
      where s.id = session_id and s.user_id = auth.uid()
    )
  )
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.tutor_sessions s
      where s.id = session_id and s.user_id = auth.uid()
    )
  );

-- REPORTS (create own; read own or moderator/admin; moderator/admin update)
create policy "reports_insert_own"
  on public.reports for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "reports_select_own_or_mod"
  on public.reports for select
  to authenticated
  using (auth.uid() = user_id or public.is_moderator_or_admin());

create policy "reports_update_mod"
  on public.reports for update
  to authenticated
  using (public.is_moderator_or_admin())
  with check (public.is_moderator_or_admin());
