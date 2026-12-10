# Gurughantaal (Vasudhaiva) — Post-MVP Backlog (P2 / P3)

**Last Updated:** 2026-12-10  
**Note:** None of these items block MVP launch.

---

- **P2-1 (Deprecate Legacy `admin_record_refund`):** Once `admin_operations_test.sql` is migrated to `admin_initiate_refund` / `admin_finalize_refund`, revoke/drop `public.admin_record_refund`.
- **P2-2 (Playwright `mobile` Project in CI):** Run `--project=mobile` alongside `--project=chromium` in `.github/workflows/ci.yml`.
- **P2-3 (Strict `npm audit` Gate):** Remove `|| true` from `npm audit --audit-level=high` in CI once any transitive upstream advisories are resolved.
- **P2-4 (Supabase Auth Hard-Delete Webhook/Job):** Wire Supabase Auth Admin API user deletion into `admin_process_deletion_request` if full `auth.users` removal (beyond profile PII anonymization) is required by legal counsel.
- **P2-5 (DB Cart Sync):** Optional cross-device cart persistence using existing `carts` / `cart_items` tables.
- **P3-1 (Vitest ESM Config Warning):** Rename `vitest.config.ts` to `vitest.config.mts` to silence Vite CJS loader warning.
