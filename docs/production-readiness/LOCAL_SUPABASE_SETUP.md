# Local Supabase Setup Guide (Isolated Development & Testing)

> **Important:** Never point local development or tests at a production Supabase project, and never reuse another project's running local Supabase ports (`54321–54324` if occupied).

## 1. Prerequisites
1. Install the Supabase CLI (`brew install supabase/tap/supabase`) and Docker Desktop.
2. Ensure no conflicting Supabase stack is occupying your chosen ports (or configure distinct ports in `supabase/config.toml` if another project uses `54321–54324`).

## 2. Initialize & Start Isolated Local Supabase
From the repository root (`/Users/priyanshusrivastava/Google/Gurughantaal`):
```bash
supabase init   # only if supabase/config.toml does not exist yet
supabase start
```
Note the printed `API URL`, `anon key`, and `service_role key`.

## 3. Apply Migrations & Seed Data
Apply all 17 migrations in `supabase/migrations/` and seed the 13 draft fragrances/products:
```bash
supabase db reset
```
*(Or apply `supabase/migrations/*.sql` in lexical order followed by `supabase/seed/seed.sql`.)*

Create the public storage bucket expected by `NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET`:
- Bucket name: `product-images` (public read, authenticated admin/staff write per migration policies).

## 4. Configure `.env.local`
Copy `.env.example` to `.env.local` and populate **only** the local Supabase values (leave Razorpay blank if testing pre-payment flows):
```env
NEXT_PUBLIC_APP_URL=http://localhost:3001
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:<your-local-kong-port>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<local-anon-key>
NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET=product-images
SUPABASE_SERVICE_ROLE_KEY=<local-service-role-key>
```

## 5. Restart the Next.js Dev Server
Restart `npm run dev` so Next.js loads `.env.local`, then verify:
```bash
curl -s http://localhost:3001/api/health
```
Expected response: `"database":"configured"`.
