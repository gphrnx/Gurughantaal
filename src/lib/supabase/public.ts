import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env, supabaseConfigured, supabasePublicConfigured } from "@/lib/env";

/**
 * Public catalogue reads use the anon key and are constrained by RLS.
 * Never use the service-role client for storefront rendering.
 */
export function createPublicClient() {
  if (!supabasePublicConfigured) {
    throw new Error("Public Supabase credentials are not configured.");
  }
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Privileged client. Server-only. Bypasses RLS, so every caller must perform
 * explicit authorisation and validation before using it.
 */
export function createAdminClient() {
  if (!supabaseConfigured) {
    throw new Error("Supabase is not configured.");
  }
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
