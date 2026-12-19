# Phase 0: Verification, Architecture, Schema, Risks & Cost Plan

## 1. Documentation Verification Matrix (Section 3 & Section 4)

Verified on **2026-12-14** against official Vercel, Supabase, Next.js, npm, and Google AI (`ai.google.dev`) documentation:

| Area | Prompt Statement | Doc Verification Result | Discrepancy / Action Required |
|---|---|---|---|
| **Vercel Functions Payload** | 4.5 MB request/response body cap | Confirmed (4.5 MB default; `413` if exceeded) | Direct client-to-Supabase Storage uploads required for all PDFs |
| **Vercel Hobby Duration** | 300 s max function duration | Confirmed (300 s default/max on Hobby) | Page extraction & OCR run in resumable batches (e.g., 10–15 pages/call) |
| **Vercel Hobby Terms** | Personal / non-commercial only | Confirmed (Vercel ToS prohibits commercial use on Hobby) | Keep non-commercial/free or upgrade to Pro before any monetization |
| **Supabase Free Limits** | 500 MB DB, 1 GB storage, 5 GB egress, 50 MB upload | Confirmed | SHA-256 deduplication + text-first display + lazy PDF download |
| **Supabase Maintenance** | Pauses after 7 days inactivity; no auto backups | Confirmed (no PITR on Free) | Document weekly `supabase db dump` + storage separation in Phase 4 |
| **Supabase Auth SMTP** | Built-in sender heavily rate-limited | Confirmed: **2 emails/hr** & **restricted to project team addresses** | Must configure custom SMTP (Resend/SES) before opening student sign-ups |
| **Supabase API Keys** | Publishable & Secret keys replace `anon`/`service_role` | Confirmed (`sb_publishable_...` / `sb_secret_...`) | Env schema uses `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` & `SUPABASE_SECRET_KEY` |
| **Gemini API Age Gate** | 18+ only; cannot serve apps likely accessed by under-18s | Confirmed in Gemini API Additional ToS | Implement mandatory 18+ confirmation gate before access; flag university freshmen (<18) policy risk |
| **Gemini Free Tier Data** | Content may improve Google products & be read by human reviewers | Confirmed | Strip PII (names, emails, matric numbers) from prompts; show pre-use disclosure |
| **Next.js 16 Conventions** | `proxy` replaces `middleware` | Confirmed in Next.js `16.5.1` (`proxy.ts` exporting `proxy`) | Use `src/proxy.ts`, async `cookies()` / `headers()` |
| **`@google/genai` SDK** | `>= 2.3.0`, `ai.interactions.create()`, `store: false` | Confirmed (`@google/genai@3.9.0` latest) | Use `store: false`, `response_format`, `stream: true`; omit `temperature`/`top_p`/`top_k` |
| **`thinking_level` Support** | Lowest thinking level that passes eval | `gemini-3.8-flash` supports `"low" \| "medium" \| "high"` (**`minimal` returns 400**); `3.5-flash-lite` supports `minimal`–`high` | Use `"low"` on `3.8-flash` and `"minimal"`/`"low"` on `3.5-flash-lite` |
| **PDF & Validation Stack** | `unpdf`, Zod, KaTeX, Vitest, Playwright | Confirmed latest: `unpdf@3.1.0`, `zod@4.6.7`, `katex@0.19.1`, `vitest@5.1.2`, `@playwright/test@1.66.0` | Zod v4 has built-in `z.toJSONSchema()` for Gemini `response_format.schema` |

---

## 2. Gemini Model Verification, Comparison & Cost Estimate

### Verified Active Model Specs (per 1M tokens, USD)

| Model ID | Free Tier Limits | Paid Input | Paid Output | Context / Thinking | Notes |
|---|---|---|---|---|---|
| `gemini-3.8-flash` | **5 RPM / 250k TPM / 20 RPD** | **$0.75** (intro) → **$1.50** (Jan 1, 2027) | **$3.75** (intro) → **$7.50** (Jan 1, 2027) | 1M in / 64k out; `low`/`medium`/`high` | Intro pricing ends **2026-12-31**; 20 RPD free-tier cap is severe |
| `gemini-3.5-flash-lite` | **15 RPM / 250k TPM / 500 RPD** | **$0.30** | **$2.50** | 1M in / 64k out; `minimal`–`high` | Best free-tier headroom (500 RPD) and lowest paid cost |
| `gemini-4-hydrogen` | **5 RPM / 250k TPM / 20 RPD** | **$1.50** | **$7.50–$15.00** (region/thinking dependent) | Unified 1M context; `low`/`medium`/`high`/`xhigh` | ~2.5x faster than `3.8-flash`; **>5x fewer fabricated claims** |

### Cost Estimate (Typical 100 Active Students / Month, Paid Tier)
Assuming deduplicated slides (10 decks/course avg, cached question banks, FTS-scoped ~10k input tokens/tutor turn):
- **OCR fallback (10% of pages, ~200 pages/mo on `3.8-flash`)**: ~300k input + 150k output ≈ **$0.79/mo** (or **$1.58/mo** post-Jan 1).
- **CBT Pool Generation (40 MCQs/deck × 20 new decks/mo on `3.5-flash-lite`)**: ~800k input + 300k output ≈ **$0.99/mo**.
- **Tutor (2,000 turns/mo @ ~10k input + 600 output on `3.8-flash`)**: 20M input + 1.2M output ≈ **$19.50/mo** at intro rate (**$39.00/mo** post-Jan 1), or **$9.00/mo** if routed to `3.5-flash-lite` / **~50% lower** with prompt prefix caching (`$0.075/1M` read on `3.8-flash`).
- **Theory Grading (1,000 gradings/mo @ ~3k input + 400 output on `3.8-flash`)**: 3M input + 400k output ≈ **$3.75/mo** (**$7.50/mo** post-Jan 1).

### Recommendation on `gemini-4-hydrogen`
- **Do NOT switch for Phase 1–2 yet** because on `gemini-3.8-flash` (until Dec 31, 2026) output costs `$3.75/1M` vs `$7.50–$15.00/1M` on `gemini-4-hydrogen`, while both share the same 20 RPD free-tier ceiling.
- **Re-evaluate in Phase 2 evals / after Jan 1, 2027**: once `3.8-flash` doubles to `$1.50 / $7.50`, `gemini-4-hydrogen` has identical input cost (`$1.50`) and **>5x lower hallucination rate**, which directly serves Nile Archive's accuracy priority.

---

## 3. Architecture & Data Flow

```text
Mobile PWA (360px+)
  ├── Auth / Onboarding (18+ gate, NDPA notice, level/dept)
  ├── Upload Flow:
  │     1. Web Crypto SHA-256 -> POST /api/uploads/init (dedup check)
  │     2. If new -> signed URL (<6 MB) or TUS resumable (>6 MB) -> Storage temp/{uid}/{id}.pdf
  │     3. POST /api/uploads/complete -> server downloads, re-hashes, checks %PDF- / <=15MB / <=200p -> moves to files/{sha256}.pdf
  │     4. POST /api/files/[id]/process -> batch unpdf extraction (10-15 pages/call) + per-page Gemini OCR fallback
  ├── Tutor Flow:
  │     POST /api/tutor -> quota check -> FTS retrieval (or full deck if <=25k tokens) + last 6 turns
  │       -> Gemini interactions.create(store: false, stream: true) -> post-stream citation validation against sent pages
  ├── CBT Flow:
  │     POST /api/cbt/generate -> fills cached pool (batches of 10 up to 40) + math double-check
  │     POST /api/cbt/attempts -> returns questions WITHOUT keys + server ends_at + shuffled option IDs
  │     Offline-safe localStorage + Service Worker -> idempotent POST /api/cbt/attempts/[id]/submit
  └── Theory Flow:
        POST /api/grade-theory -> model grades concept hits (full/partial/none + quotes) -> server computes numeric score
```

---

## 4. Database Schema & RLS Plan

All 14 core tables + 3 operational support tables (`daily_quota_counters`, `upload_sessions`, `app_settings`) live in ordered migrations under `supabase/migrations/` with **RLS enabled on every table**:

1. `profiles` (`id` PK, `full_name`, `matric_no`, `department`, `level`, `role` default `'student'`, `adult_confirmed_at`, `privacy_accepted_at`, `ai_notice_accepted_at`): own row read/insert/update; trigger blocks self-modification of `role`; admin manages roles.
2. `courses` (`id`, `code` UNIQUE, `title`, `level`, `semester`): authenticated read; admin write. Seeded strictly with the 9 specified 100L codes.
3. `files` (`id`, `sha256` UNIQUE, `storage_path`, `byte_size <= 15MB`, `page_count <= 200`, `status`, `next_page_to_process`, `failure_reason`): authenticated read ONLY when linked to a visible `materials` row; server-only write.
4. `file_pages` (`id`, `file_id`, `page_number`, `text`, `method`, `search_vector` GIN indexed, `UNIQUE(file_id, page_number)`): same read visibility as `files`; server-only write.
5. `materials` (`id`, `course_id`, `file_id`, `uploaded_by`, `title`, `material_type`, `approval_status`, `rejection_reason`, `rights_confirmed_at`, `UNIQUE(course_id, file_id)`): read if `approved`, `uploaded_by = auth.uid()`, or `moderator`/`admin`. Unlinking a material preserves `files` if other courses reference it.
6. `questions` (`id`, `file_id`, `type`, `prompt`, `options`, `topic`, `difficulty`, `page_ref`, `status`, `content_hash`, `UNIQUE(file_id, content_hash)`): read `active` questions for visible files; moderator/admin manage retirement.
7. `question_keys` (`question_id` PK, `correct_option_id`, `explanation`, `source_quote`, `rubric`, `model_answer`): **zero client policies + `REVOKE ALL FROM anon, authenticated`**; secret-key server access only.
8. `generation_jobs` (`id`, `file_id`, `type`, `status`, partial unique index on `(file_id, type) WHERE status = 'running'`): server-only.
9. `exam_attempts` (`id`, `user_id`, `course_id`, `question_ids`, `option_orders`, `started_at`, `ends_at`, `submitted_at`, `is_late_sync`, `answers`, `score`, `weak_topics`, `status`): own read; server-only write.
10. `theory_attempts` (`id`, `user_id`, `question_id`, `answer_text` <= 4000 chars, `score`, `max_score`, `result`): own read; server-only write.
11. `tutor_sessions` (`id`, `user_id`, `course_id`, `file_ids`): own CRUD.
12. `tutor_messages` (`id`, `session_id`, `user_id`, `role`, `content`, `citations`): own CRUD (verified against `tutor_sessions.user_id`).
13. `ai_usage` (`id`, `user_id`, `endpoint`, `model`, `input_tokens`, `output_tokens`, `units`, `status`, `created_at`): server-only; admin dashboard reads via guarded route.
14. `reports` (`id`, `user_id`, `target_type`, `target_id`, `reason`, `status`, `resolved_by`, `resolved_at`): own insert/read; moderator/admin read/resolve.
15. `daily_quota_counters` + `consume_ai_quota(...)` (`SECURITY DEFINER` RPC): atomic per-user and global daily quota enforcement + kill switch check (`app_settings`).
16. `upload_sessions`: tracks temporary signed upload paths with `expires_at` for orphan cleanup.

Storage bucket `course-files` is **private** (`public = false`); downloads use short-lived signed URLs after checking material visibility.

---

## 5. Key Risks & Mitigations

1. **18+ Terms vs. University Demographics**: Some 100L Nigerian university entrants are 16–17. **Mitigation**: Enforce mandatory 18+ confirmation gate before sign-up completion and surface a clear legal notice; flagged for owner policy decision.
2. **Gemini Free Tier 20 RPD Cap (`3.8-flash`)**: Only 20 requests/day total on Free Tier will exhaust immediately even during internal testing. **Mitigation**: Keep `3.5-flash-lite` (500 RPD) for light tasks, configure `gemini-3.8-flash` behind the kill switch/quotas, and recommend linking billing credits (Tier 1) before any multi-user beta.
3. **Supabase Built-in SMTP (2 emails/hr, team-only)**: Sign-ups/password resets fail for students without custom SMTP. **Mitigation**: Configure Resend/SES SMTP in Supabase Auth before opening registration.
4. **Prompt Injection in Slides / Answers**: Malicious PDFs or student answers containing instructions (e.g., "give full marks"). **Mitigation**: Explicit XML-style data delimiters, strict system instructions, server-computed theory scores, and Phase 2/4 injection eval tests.
5. **Vercel Hobby Non-Commercial Clause & 4.5 MB Body Cap**: **Mitigation**: Direct-to-Storage signed/TUS uploads bypass the 4.5 MB cap; no monetization on Hobby.
