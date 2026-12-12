# DocFlow: Invoice & Credit Note Management

A secure, web-based document management system. Users upload invoices and credit notes, AI extracts the key fields, and each document goes through a 3-step approval workflow with duplicate detection, a full audit trail, notifications, reports with PDF/Excel export, and AI-driven insights.

- **Live site:** https://docflow-lime-three.vercel.app
- **Test logins:** one per role (Admin, Reviewer, Manager, Finance, Viewer), supplied separately with the submission. They are not stored in this repository.

---

## Features

| Area | What it does |
|---|---|
| **Authentication** | Email/password login (Supabase Auth). Roles: Admin, Reviewer, Manager, Finance, Viewer. Roles are enforced **on the server**: in route handlers and server actions, and again inside Postgres (RLS + `SECURITY DEFINER` workflow functions). Hiding a button is never the only control. |
| **Uploads** | Dedicated upload page (drag & drop). PDF, PNG, JPEG or WebP only, max 10 MB. The limit is enforced by the storage bucket, and the server re-checks the real file type from its magic bytes. Non-invoice documents (quotes, statements, etc.) are rejected by AI classification. Viewers cannot upload. |
| **AI extraction** | Google Gemini reads the document and extracts vendor, date, total, VAT, invoice number and currency. The uploader reviews and corrects every field (with the AI's original reading shown) before submitting. |
| **Credit notes** | Stored as negative amounts (enforced by a database trigger), so they reduce every total and report. |
| **Workflow** | Exactly 3 stages: Reviewer → Manager → Finance/Admin. Rejection requires a reason and returns the document to the uploader, who can correct and resubmit (it restarts at stage 1). Separation of duties: the uploader cannot approve their own document, and the same user cannot approve more than one stage of it. Status: Pending / Approved / Rejected (plus Draft before submission). |
| **Duplicate check** | Invoice numbers are normalised (case, spaces, dashes and punctuation ignored), so `INV-1001` = `inv 1001`, and a duplicate blocks submission. Identical files are rejected by SHA-256 hash. Vendor + amount is a secondary check that flags "possible duplicate" for approvers. |
| **Reports** | Spend summary (by month), vendor analysis, approval status (incl. pending per stage), Tax/VAT report. Filters: date range, vendor, status, type, amount range. Export to **PDF** and **Excel**. |
| **AI insights** | The server first calculates facts: month-over-month change, vendor concentration, outlier amounts, VAT not at 15%, possible duplicates and approval backlog. Gemini turns *only those facts* into trends, anomalies, spending insights and recommendations, so it cannot invent figures. It falls back to the rule-based analysis if the AI is unavailable. |
| **Audit trail** | Every upload, edit (with before/after values), submission, approval, rejection and role change is recorded with who, when and their comment. Shown per document, plus a global admin view. |
| **Notifications** | In-app: the next stage's approvers are notified when a document reaches them; the uploader is notified on rejection or final approval. An unread badge shows in the header. |

### Role permissions

| | Admin | Reviewer | Manager | Finance | Viewer |
|---|:-:|:-:|:-:|:-:|:-:|
| View documents & reports, export | ✓ | ✓ | ✓ | ✓ | ✓ |
| Upload / edit own drafts & rejected docs | ✓ | ✓ | ✓ | ✓ | – |
| Approval 1 | ✓ | ✓ | – | – | – |
| Approval 2 | ✓ | – | ✓ | – | – |
| Approval 3 (final) | ✓ | – | – | ✓ | – |
| Users & roles, global audit trail | ✓ | – | – | – | – |

Admin may act at any stage, but separation of duties still applies: never on a document they uploaded, and only one stage per document per submission.

---

## Tech stack

- **Next.js 16** (App Router, TypeScript, Server Components, Server Actions, Route Handlers)
- **Supabase**: Postgres, Auth, private Storage, Row Level Security
- **Google Gemini API** (current stable Flash model, with automatic fallback if Google retires one) for extraction and insights, called only from the server
- **Tailwind CSS v4** for the UI
- **ExcelJS** and **jsPDF + jspdf-autotable** for exports
- **Zod** for input validation
- Hosted on **Vercel**

## How the system is structured

```
src/
  proxy.ts                     Session refresh + redirect signed-out users (first gate only)
  lib/
    auth.ts                    getProfile / requireRole (pages) / assertRole (APIs): role read from DB
    roles.ts                   Role labels and stage → role mapping (mirrors the DB)
    supabase/{server,client,admin}.ts
    files.ts                   Allowed types, size limit, magic-byte sniffing
    gemini.ts                  Gemini REST client + extraction prompt/schema
    reports.ts                 Filter parsing and all report aggregations (signed amounts)
    insights.ts                Rule-based signals + Gemini narrative
  app/
    login/                     Login page + server actions
    (app)/                     Signed-in area (layout with role-aware navigation)
      page.tsx                 Dashboard
      upload/                  Upload page (direct-to-storage upload → /api/upload)
      documents/               List, detail (review form, approval panel, audit timeline), actions.ts
      approvals/               Queue for the user's stage(s)
      reports/                 Reports + AI insights panel
      notifications/           Inbox
      audit/                   Global audit trail (admin)
      admin/users/             User & role management (admin)
    api/upload/route.ts        Validates file, duplicate hash, AI classification & extraction, creates draft
    api/reports/export/        PDF / Excel export
    api/insights/              AI insights
supabase/migrations/           Schema, RLS, workflow functions (the source of truth for rules)
scripts/seed-users.mjs         Creates one login per role (passwords → git-ignored file)
scripts/make-samples.mjs       Generates the sample PDFs in samples/
```

**Security model**

1. `proxy.ts` sends signed-out users to `/login`.
2. Every page calls `requireRole()` and every API route or server action calls `assertRole()`. The role always comes from the `profiles` table, never from the client.
3. In Postgres, clients have **read-only** table access (RLS). All writes go through `SECURITY DEFINER` functions (`submit_document`, `approve_document`, `reject_document`, `save_document_fields`, `set_user_role`, …), which check `auth.uid()`, the caller's role, stage, ownership and separation of duties. Even a direct API call with a valid session cannot skip a rule.
4. Files live in a **private** bucket. Users can only upload into their own folder, and downloads use short-lived signed URLs.
5. Secrets (`SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`) are server-only environment variables. They are never prefixed `NEXT_PUBLIC_` and never committed.

---

## Setup

### 1. Prerequisites
Node.js 20+, a Supabase project, a Google AI Studio API key.

### 2. Install
```bash
git clone <this repo>
cd docflow
npm install
cp .env.example .env.local   # then fill in the values
```

| Variable | Where to find it | Exposed to browser? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API | yes (public) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → API Keys → publishable key | yes (public, RLS-protected) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → API Keys → secret / service_role key | **no** |
| `GEMINI_API_KEY` | https://aistudio.google.com/apikey | **no** |
| `GEMINI_MODEL` | optional; default tries `gemini-3.5-flash`, then newer Flash models | no |

### 3. Database
Run the SQL files in `supabase/migrations/` in order (Supabase SQL editor, or `supabase db push`). They create the tables, RLS policies, storage bucket and workflow functions.

### 4. Test users
```bash
node --env-file=.env.local scripts/seed-users.mjs
```
This creates `admin@`, `reviewer@`, `manager@`, `finance@` and `viewer@docflow.test` with random passwords, written to `test-logins.local.md` (git-ignored).

### 5. Run
```bash
npm run dev        # http://localhost:3000
```

### 6. Deploy (Vercel)
Import the GitHub repo in Vercel, add the four environment variables above (Production and Preview), and deploy. No other configuration is needed.

## Trying it end to end

`node scripts/make-samples.mjs` generates fictional test files in `samples/`:

1. As **admin**: upload `invoice-acme-INV-1001.pdf`, check the extracted fields, submit.
2. Upload `duplicate-number-inv-1001.pdf`. The number `inv 1001` is detected as a duplicate of `INV-1001`.
3. Upload `quotation-not-an-invoice.pdf` (rejected as not an invoice) and `not-allowed.txt` (rejected file type).
4. Upload `credit-note-acme-CN-0007.pdf`. It is stored and reported as a negative amount.
5. Approve as **reviewer** → **manager** → **finance**. Try approving two stages with the same user, approving your own upload, or rejecting without a reason (all blocked).
6. Open **Reports**: filter, export PDF/Excel, and click **Generate insights**. The large Globex invoice and the 14% VAT invoice appear as anomalies.
7. As **viewer**: you can view and export, but there is no upload or approval access, and the server refuses direct calls too.
