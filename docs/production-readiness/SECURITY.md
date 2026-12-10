# Gurughantaal (Vasudhaiva) — Security Architecture & Controls

**Last Updated:** 2026-12-09  
**Phase:** 6 (Authentication, Authorization & Security)

---

## 1. Authentication & Session Controls
- **Supabase SSR:** `src/proxy.ts` refreshes auth cookies and redirects unauthenticated requests to `/account/*` and `/admin/*` to `/login?next=...`.
- **Open-Redirect Protection:** `safeRedirectPath()` (`src/lib/utils.ts`) rejects protocol-relative (`//`), backslash-prefixed (`/\`), URL-encoded slash prefixes (`/%2f`, `/%5c`), and control characters (`[\x00-\x1f\x7f]`), used in `login-form.tsx`, `signup-form.tsx`, and `/auth/callback`.
- **Server-Side Auth:** Every server action and protected route re-validates `supabase.auth.getUser()` and `user_roles` on the server; UI hiding is never relied on for access control.

## 2. Transport, Headers & CSP
Configured in `next.config.ts`:
- `Content-Security-Policy` scoped to `'self'`, Supabase (`*.supabase.co`), and Razorpay (`checkout.razorpay.com`, `api.razorpay.com`, `lumberjack.razorpay.com`); `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`.
- `Strict-Transport-Security` (`max-age=63072000; includeSubDomains; preload`) in production, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.

## 3. Rate Limiting & Abuse Protection
PostgreSQL-backed sliding/windowed rate limiting (`public.consume_rate_limit`) is enforced on:
- `/api/checkout` (IP + email)
- `/api/cart/quote` (60/min per IP)
- `/api/payments/razorpay/order` (15/5min per IP)
- `/api/payments/razorpay/verify` (IP)
- `/api/orders/track` (12/15min per IP)
- `/api/contact` (IP + email)
- `/api/shipping/check` (30/5min per IP)

`clientIpFromHeaders()` prefers single-value edge headers (`cf-connecting-ip`, `x-vercel-forwarded-for`, `x-real-ip`) and falls back to the rightmost untrusted hop of `x-forwarded-for`.

## 4. Internal & Webhook Authentication
- `/api/payments/razorpay/webhook`: HMAC-SHA256 verified with `timingSafeEqual` against raw body (512 KB cap).
- `/api/cron/release-reservations` & `/api/internal/reconcile-payments`: `Authorization: Bearer <CRON_SECRET>` verified with `safeEqualStrings` (`timingSafeEqual`), failing closed if `CRON_SECRET` is unset.

## 5. External Platform Security Deferred to Phase 12
- Supabase Auth email confirmation, password policy, and SMTP rate limits.
- Supabase Storage bucket MIME/size policies in hosted project.
- Production WAF / DDoS rules and domain TLS certificates.
