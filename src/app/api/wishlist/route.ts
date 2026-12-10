import { z } from "zod";
import { supabaseConfigured } from "@/lib/env";
import { jsonError, jsonOk, readJsonLimited } from "@/lib/http";
import { createAuthClient } from "@/lib/supabase/auth";
import { createAdminClient } from "@/lib/supabase/public";
import { isSameOrigin } from "@/lib/security";

export const runtime = "nodejs";

export async function GET(request: Request) {
  if (!supabaseConfigured) {
    return jsonOk({ inWishlist: false, configured: false });
  }
  const productId = new URL(request.url).searchParams.get("productId");
  if (!productId) return jsonError("Product is required.", 422);

  const supabase = await createAuthClient();
  if (!supabase) return jsonOk({ inWishlist: false, configured: false });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonOk({ inWishlist: false, authenticated: false });

  const { data: wishlist } = await supabase
    .from("wishlists")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!wishlist) return jsonOk({ inWishlist: false, authenticated: true });

  const { data: item } = await supabase
    .from("wishlist_items")
    .select("id")
    .eq("wishlist_id", wishlist.id)
    .eq("product_id", productId)
    .maybeSingle();

  return jsonOk({ inWishlist: Boolean(item), authenticated: true });
}

const schema = z.object({
  productId: z.string().uuid(),
  action: z.enum(["add", "remove", "toggle"]).default("toggle"),
});

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Invalid request origin.", 403);
  if (!supabaseConfigured) return jsonError("Wishlists are not available in preview mode.", 503);

  let body: unknown;
  try {
    body = await readJsonLimited(request, 4 * 1024);
  } catch {
    return jsonError("Invalid request format.", 415);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError("Invalid wishlist request.", 422);

  const supabase = await createAuthClient();
  if (!supabase) return jsonError("Authentication is not configured.", 503);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError("Please sign in to use your wishlist.", 401);

  const admin = createAdminClient();
  const { data: product } = await admin
    .from("products")
    .select("id")
    .eq("id", parsed.data.productId)
    .eq("status", "published")
    .maybeSingle();
  if (!product) return jsonError("Product not found.", 404);

  let { data: wishlist } = await supabase
    .from("wishlists")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!wishlist) {
    const { data: created, error } = await supabase
      .from("wishlists")
      .insert({ user_id: user.id })
      .select("id")
      .single();
    if (error) return jsonError("Could not create your wishlist.", 500);
    wishlist = created;
  }

  const { data: existing } = await supabase
    .from("wishlist_items")
    .select("id")
    .eq("wishlist_id", wishlist.id)
    .eq("product_id", parsed.data.productId)
    .maybeSingle();

  const shouldAdd =
    parsed.data.action === "add" || (parsed.data.action === "toggle" && !existing);

  if (shouldAdd && !existing) {
    const { error } = await supabase.from("wishlist_items").insert({
      wishlist_id: wishlist.id,
      product_id: parsed.data.productId,
    });
    if (error) return jsonError("Could not update your wishlist.", 500);
    return jsonOk({ inWishlist: true });
  }

  if (!shouldAdd && existing) {
    const { error } = await supabase.from("wishlist_items").delete().eq("id", existing.id);
    if (error) return jsonError("Could not update your wishlist.", 500);
    return jsonOk({ inWishlist: false });
  }

  return jsonOk({ inWishlist: Boolean(existing) });
}
