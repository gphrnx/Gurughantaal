import "server-only";
import { createAdminClient } from "@/lib/supabase/public";
import { supabaseConfigured } from "@/lib/env";

export async function consumeRateLimit({
  key,
  scope,
  limit,
  windowSeconds,
}: {
  key: string;
  scope: string;
  limit: number;
  windowSeconds: number;
}) {
  if (!supabaseConfigured) {
    return { allowed: false, configured: false, retryAfterSeconds: windowSeconds };
  }
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("consume_rate_limit", {
    p_key: key,
    p_scope: scope,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });

  if (error) {
    console.error("[rate-limit] Database error", { scope, code: error.code });
    return { allowed: false, configured: true, retryAfterSeconds: windowSeconds };
  }

  const result = Array.isArray(data) ? data[0] : data;
  return {
    allowed: Boolean(result?.allowed),
    configured: true,
    retryAfterSeconds: Number(result?.retry_after_seconds ?? windowSeconds),
  };
}
