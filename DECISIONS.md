# Architectural & Technical Decisions (Nile Archive)

All non-trivial choices, platform verifications, and trade-offs are recorded here as phases progress.

---

## Phase 0 — Verification & Planning (2026-12-14)

### 1. Platform & SDK Verification Notes (Official Docs vs. Prompt)
Checked against official documentation on 2026-12-14:
- **Next.js (`16.5.1`)**: Confirmed `middleware.ts` is deprecated in Next.js 16 and replaced by `proxy.ts` exporting `proxy(request: NextRequest)`. Request APIs (`cookies()`, `headers()`) are strictly asynchronous.
- **Google Gen AI SDK (`@google/genai@3.9.0`)**: Confirmed `>= 2.3.0` requirement is satisfied. Uses `ai.interactions.create()` with `store: false`, `system_instruction`, `stream: true` (async iterable events), and `response_format: { type: "text", mime_type: "application/json", schema }`. Note: `gemini-3.8-flash` supports `thinking_level` values `"low" | "medium" | "high"` (`"minimal"` throws `400 INVALID_ARGUMENT`); `gemini-3.5-flash-lite` supports `"minimal"` through `"high"`.
- **Gemini Models & Free-Tier Limits (Critical Finding)**:
  - `gemini-3.8-flash`: Paid tier is `$0.75 / $3.75` per 1M input/output tokens (introductory rate through **Dec 31, 2026**, doubling to `$1.50 / $7.50` on **Jan 1, 2027**). **Free Tier limit is only 5 RPM / 20 RPD / 250k TPM** project-wide.
  - `gemini-3.5-flash-lite`: Paid tier is `$0.30 / $2.50` per 1M input/output tokens. **Free Tier limit is 15 RPM / 500 RPD / 250k TPM**.
  - `gemini-4-hydrogen`: Paid tier is `$1.50` input / `$7.50–$15.00` output per 1M tokens (region/thinking dependent), unified 1M context, `5 RPM / 20 RPD` on Free Tier, ~2.5x faster than `3.8-flash` and >5x fewer fabricated claims on benchmarks.
  - **Decision**: Keep `GEMINI_MODEL_REASONING=gemini-3.8-flash` and `GEMINI_MODEL_LIGHT=gemini-3.5-flash-lite` in `.env.example` for Phase 0/1, with `thinking_level: "low"` by default for Flash reasoning calls to control latency and output token spend. Re-evaluate switching `GEMINI_MODEL_REASONING` to `gemini-4-hydrogen` (or Paid Tier) before live student beta because (a) `3.8-flash` free tier is capped at 20 RPD and (b) `3.8-flash` introductory pricing ends 2027-01-01.
  - **Implementation requirement override**: The current Phase 1 build requires `gemini-3.8-flash` as the default for all model routes. `GEMINI_TUTOR_MODEL` and `GEMINI_LIGHT_MODEL` now default to `gemini-3.8-flash`; explicit environment values can still override the defaults.
- **Supabase Free Tier & Keys**:
  - Confirmed 500 MB DB, 1 GB Storage, 5 GB egress, 50 MB max file upload, 7-day inactivity auto-pause, and no automatic backups or PITR.
  - Confirmed built-in SMTP is restricted to project team addresses and capped at **2 emails/hour** globally — custom SMTP (e.g., Resend) must be configured before public sign-ups.
  - Confirmed new API key format: `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`) and `SUPABASE_SECRET_KEY` (`sb_secret_...`).
  - Confirmed TUS resumable uploads for files `> 6 MB` use `https://<project-ref>.storage.supabase.co/storage/v1/upload/resumable` with `x-signature` from `createSignedUploadUrl()`.
- **Vercel Limits**:
  - Confirmed 4.5 MB request/response body cap on Functions, 300 s max duration on Hobby, and strict personal/non-commercial Terms of Service on Hobby.
- **Zod (`4.6.7`) & PDF extraction (`unpdf@3.1.0`)**:
  - `unpdf` runs cleanly in serverless Node without `canvas` or browser globals.
  - Zod v4 includes native JSON Schema conversion (`z.toJSONSchema()`), removing the need for third-party `zod-to-json-schema`.

### 2. Schema & Architecture Decisions
- **Atomic Quota Enforcement**: Rather than aggregating `ai_usage` on every request (which races under parallel calls), quota enforcement will use a dedicated `daily_quota_counters` table with row-level `INSERT ... ON CONFLICT DO UPDATE` checking both per-user and global daily ceilings atomically inside a single `SECURITY DEFINER` Postgres function (`consume_ai_quota`). `ai_usage` remains the immutable audit/token ledger.
- **File Ownership & Multi-Course Deduplication**: `files` holds physical PDF state (`sha256` unique) and `materials` links a `file` to a `course`. Removing a material link from one course never deletes the underlying `files` row or Storage object while other `materials` still reference it; an orphan cleanup check runs only when reference count hits zero.
- **Zero Client Access to Answer Keys**: `question_keys` has RLS enabled with **zero** client policies and `REVOKE ALL` from `anon`/`authenticated`. Only the server secret-key client accesses it during attempt scoring and post-submission review.
- **Temporary Upload Hygiene**: Client-direct signed/TUS uploads go to `temp/{user_id}/{upload_id}.pdf` tracked in `upload_sessions` with a short TTL (`expires_at`). Upon `/api/uploads/complete`, the server verifies SHA-256, `%PDF-` magic bytes, 15 MB cap, and `<= 200` page count before moving to `files/{sha256}.pdf` (or deleting temp if a duplicate was raced into `files/`).
- **Seed Courses**: Seed strictly the 9 specified course codes (`CHM 101`, `CHM 107`, `GET 101`, `GST 111`, `MTH 101`, `MTH 103`, `PHY 101`, `PHY 103`, `PHY 107`) with editable titles where unverified, never inventing unverified course data.
