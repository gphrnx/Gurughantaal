import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { env, supabaseConfigured } from "@/lib/env";

export async function createAuthClient() {
  if (!supabaseConfigured) return null;
  const cookieStore = await cookies();

  return createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL!,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // Server Components cannot write cookies. The proxy refreshes the
            // session; route handlers and server actions can set cookies.
          }
        },
      },
    },
  );
}

export async function getCurrentUser() {
  const supabase = await createAuthClient();
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

export async function getCurrentProfile() {
  const supabase = await createAuthClient();
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const [{ data: profile }, { data: roles }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", user.id),
  ]);

  const roleSet = new Set((roles ?? []).map((entry) => entry.role));
  return {
    user,
    profile,
    roles: roleSet,
    isAdmin: roleSet.has("admin") || roleSet.has("staff"),
    isSuperAdmin: roleSet.has("admin"),
  };
}

export async function requireAdmin() {
  const context = await getCurrentProfile();
  if (!context?.isAdmin) {
    return null;
  }
  return context;
}
