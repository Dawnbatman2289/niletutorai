# Nile Archive

> **Disclaimer:** Nile Archive is an independent student study project built for Nile University of Nigeria students. It is **not** an official university product.

A mobile-first, low-bandwidth academic workspace featuring course material shelves, a slide-grounded AI tutor with inline page citations, a resilient offline-capable timed CBT exam simulator, and a rubric-based theory answer grader.

---

## Core Architecture

- **Frontend / App:** Next.js 16 (App Router, TypeScript strict), Tailwind CSS, Lucide React, KaTeX (lazy-loaded)
- **Database, Auth & Storage:** Supabase (PostgreSQL with Row-Level Security, `@supabase/ssr`, private Storage with signed & TUS resumable uploads)
- **AI Engine:** Official `@google/genai` SDK using `ai.interactions.create()` with `store: false`, structured JSON outputs validated with Zod, and `stream: true` for streamed responses (default model `gemini-3.8-flash`; Gemini calls run in server Route Handlers)
- **PDF Processing:** Serverless text extraction via `unpdf` with per-page Gemini OCR fallback for scanned/broken pages
- **Phase 1 upload flow:** Browser Web Crypto computes SHA-256; `/api/uploads/init` reuses matching `files` and links them through `materials`; new PDFs are verified and page-indexed in `file_pages` by `/api/uploads/complete` and `/api/files/[id]/process`. The SQL is in `supabase/migrations/0001_initial_schema.sql` and `0002_storage_and_seed.sql`.
- **Phase 3 CBT flow:** `/api/cbt/generate` creates Zod-validated slide-grounded questions with the official Interactions API and records attempts in the existing `questions`, `question_keys`, and `exam_attempts` tables. Answer keys stay server-only until submission; the material workspace persists timed progress in `localStorage`, and `/api/cbt/sync` grades and returns the review only after submission, including queued results when connectivity returns. No additional Phase 3 migration is required.

## Environment Setup

1. Copy `.env.example` to `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
2. Fill in your Supabase project URL, Publishable Key (`sb_publishable_...`), Secret Key (`sb_secret_...`), and server-side `GEMINI_API_KEY`.
3. Never commit `.env.local` or expose `SUPABASE_SECRET_KEY` / `GEMINI_API_KEY` to client bundles.

## Phased Build Roadmap

- **Phase 0:** Documentation verification, architecture, PostgreSQL schema & RLS plan, cost/risk analysis.
- **Phase 1:** Project setup, Supabase Auth & 18+/privacy onboarding, seeded courses, migrations & RLS, atomic quotas, deduplicated PDF upload, batch extraction/OCR, moderation queue.
- **Phase 2:** Slide-grounded AI tutor (ranked FTS retrieval via `0003_search_file_pages.sql`, streaming with `ai.interactions.create()` and `store: false`, verified `[Page X]` citations, lazy KaTeX rendering).
- **Phase 3:** Slide-grounded structured MCQ generation, timed attempts, `localStorage` recovery and offline result sync, deterministic review with page citations.
- **Phase 4:** Rubric-based theory grader, reporting, admin dashboard, account deletion, accessibility & performance audit, backup/restore runbook.

## Supabase Free Tier Operations Note

- Supabase Free projects pause after **7 days of inactivity** and do **not** include automatic backups or PITR.
- Before public launch, configure a **Custom SMTP** provider in Supabase Auth (built-in SMTP is limited to team members and 2 emails/hour) and schedule weekly logical exports via `supabase db dump -f backup.sql`.
