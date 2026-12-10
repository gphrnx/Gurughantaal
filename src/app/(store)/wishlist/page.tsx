import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Heart, LockKeyhole } from "lucide-react";
import { CornerOrnaments, OrnamentDivider } from "@/components/brand/ornaments";
import { WishlistRemoveButton } from "@/components/account/wishlist-remove-button";
import { createAuthClient } from "@/lib/supabase/auth";
import { formatINR } from "@/lib/utils";

export const metadata = {
  title: "Wishlist",
  description: "Fragrances saved to your Vasudhaiva wishlist.",
  robots: { index: false, follow: true },
};

type WishlistItem = {
  id: string;
  product_id: string;
  products:
    | {
        slug: string;
        fragrances:
          | { english_name: string; hindi_name: string; image_url: string | null }
          | Array<{ english_name: string; hindi_name: string; image_url: string | null }>
          | null;
        product_images: Array<{ url: string; alt_text: string | null; position: number }> | null;
        product_variants: Array<{ price_paise: number; active: boolean }> | null;
      }
    | null;
};

export default async function WishlistPage() {
  const supabase = await createAuthClient();
  if (!supabase) {
    return <WishlistShell><ConfigNotice /></WishlistShell>;
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <WishlistShell>
        <div className="mx-auto max-w-md rounded-2xl border border-[#c99a42]/35 bg-[#fff9ec] p-8 text-center">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-[#c99a42]/40 text-[#9b7a3f]">
            <LockKeyhole size={26} strokeWidth={1.3} />
          </span>
          <h2 className="mt-4 font-display text-3xl text-[#061322]">Sign in to see your wishlist</h2>
          <p className="mt-2 text-sm leading-6 text-[#5c5548]">
            Save fragrances you love and return to them later.
          </p>
          <Link href="/login?next=/wishlist" className="btn-gold mt-5">
            Sign In
          </Link>
        </div>
      </WishlistShell>
    );
  }

  const { data: wishlist } = await supabase
    .from("wishlists")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  const { data: items } = wishlist
    ? await supabase
        .from("wishlist_items")
        .select(
          `id, product_id,
           products!inner(slug, fragrances!inner(english_name, hindi_name, image_url),
             product_images(url, alt_text, position),
             product_variants(price_paise, active))`,
        )
        .eq("wishlist_id", wishlist.id)
        .order("created_at", { ascending: false })
    : { data: [] };

  const wishlistItems = (items ?? []) as unknown as WishlistItem[];

  return (
    <WishlistShell>
      {wishlistItems.length === 0 ? (
        <div className="mx-auto max-w-md rounded-2xl border border-[#c99a42]/35 bg-[#fff9ec] p-8 text-center">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-[#c99a42]/40 text-[#9b7a3f]">
            <Heart size={26} strokeWidth={1.3} />
          </span>
          <h2 className="mt-4 font-display text-3xl text-[#061322]">Your wishlist is empty</h2>
          <p className="mt-2 text-sm leading-6 text-[#5c5548]">
            Use the heart button on a fragrance page to save it here.
          </p>
          <Link href="/fragrances" className="btn-gold mt-5">
            Explore Fragrances <ArrowRight size={15} />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          {wishlistItems.map((item) => {
            const product = item.products;
            const fragrance = Array.isArray(product?.fragrances)
              ? product?.fragrances[0]
              : product?.fragrances;
            const image =
              [...(product?.product_images ?? [])].sort((a, b) => a.position - b.position)[0]?.url ||
              fragrance?.image_url ||
              "/assets/brand/vasudhaiva-logo.png";
            const prices = (product?.product_variants ?? [])
              .filter((variant) => variant.active && variant.price_paise > 0)
              .map((variant) => variant.price_paise);
            const price = prices.length ? Math.min(...prices) : null;
            return (
              <article key={item.id} className="overflow-hidden rounded-xl border border-[#c99a42]/30 bg-[#fff9ec]">
                <Link href={`/products/${product?.slug}`} className="relative block aspect-[4/5] bg-[#f1dfbd]">
                  <Image src={image} alt={fragrance?.english_name || "Fragrance"} fill sizes="(max-width: 640px) 50vw, 25vw" className="object-cover" />
                </Link>
                <div className="p-3">
                  <p className="font-hindi text-xs text-[#7a571e]">{fragrance?.hindi_name}</p>
                  <Link href={`/products/${product?.slug}`} className="mt-0.5 block font-display text-lg font-semibold leading-tight text-[#061322] hover:text-[#8b631f]">
                    {fragrance?.english_name}
                  </Link>
                  <p className="mt-1 text-xs font-medium text-[#6f5a36]">
                    {price ? `From ${formatINR(price)}` : "Availability being finalised"}
                  </p>
                  <div className="mt-2 border-t border-[#c99a42]/20 pt-2">
                    <WishlistRemoveButton productId={item.product_id} />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </WishlistShell>
  );
}

function WishlistShell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <section className="cosmic frame-border relative overflow-hidden border-b border-[#c99a42]/35">
        <CornerOrnaments />
        <div className="container-page relative py-9 text-center lg:py-11">
          <p className="eyebrow text-[#d8b56b]">Saved for later</p>
          <h1 className="heading-hero mt-3 !text-[clamp(2.8rem,5.5vw,4.6rem)] text-[#f7dfa4]">My Wishlist</h1>
          <OrnamentDivider className="mx-auto mt-4 max-w-[260px]" />
        </div>
      </section>
      <section className="bg-[#f9f0dd] py-10 sm:py-14">
        <div className="container-page">{children}</div>
      </section>
    </>
  );
}

function ConfigNotice() {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-[#c99a42]/35 bg-[#fff9ec] p-8 text-center">
      <h2 className="font-display text-3xl text-[#061322]">Wishlists need the account database</h2>
      <p className="mt-2 text-sm leading-6 text-[#5c5548]">
        This environment is running in catalogue preview mode. Configure Supabase to enable
        customer accounts and wishlists.
      </p>
    </div>
  );
}
