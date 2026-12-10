import { HeaderClient } from "@/components/layout/header-client";
import { supabaseConfigured } from "@/lib/env";
import { createPublicClient } from "@/lib/supabase/public";
import { getCurrentUser } from "@/lib/supabase/auth";

type HeaderSettings = {
  business_name: string | null;
  logo_url: string | null;
  announcement_banner: string | null;
};

export async function StoreHeader() {
  const user = await getCurrentUser();

  let settings: HeaderSettings | null = null;
  if (supabaseConfigured) {
    try {
      const supabase = createPublicClient();
      const { data } = await supabase
        .from("store_settings")
        .select("business_name, logo_url, announcement_banner")
        .eq("id", true)
        .maybeSingle();
      settings = (data as HeaderSettings | null) ?? null;
    } catch {
      // The storefront must keep rendering if settings cannot be read.
      settings = null;
    }
  }

  return (
    <HeaderClient
      isAuthenticated={Boolean(user)}
      announcement={settings?.announcement_banner ?? null}
      logoUrl={settings?.logo_url ?? null}
      businessName={settings?.business_name || "Vasudhaiva"}
    />
  );
}
