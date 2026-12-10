"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Heart, Loader2 } from "lucide-react";

export function WishlistButton({
  productId,
  initialInWishlist,
  authenticated,
}: {
  productId: string;
  initialInWishlist: boolean;
  authenticated: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [inWishlist, setInWishlist] = useState(initialInWishlist);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!authenticated) return;
    let cancelled = false;
    fetch(`/api/wishlist?productId=${encodeURIComponent(productId)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as { inWishlist?: boolean };
        if (!cancelled && typeof data.inWishlist === "boolean") {
          setInWishlist(data.inWishlist);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authenticated, productId]);

  async function toggle() {
    if (!authenticated) {
      router.push(`/login?next=${encodeURIComponent(pathname)}`);
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/wishlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, action: "toggle" }),
      });
      const data = (await response.json()) as { inWishlist?: boolean; message?: string };
      if (response.status === 401) {
        router.push(`/login?next=${encodeURIComponent(pathname)}`);
        return;
      }
      if (!response.ok) {
        setError(data.message || "Could not update your wishlist.");
        return;
      }
      setInWishlist(Boolean(data.inWishlist));
    } catch {
      setError("Could not update your wishlist.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        aria-pressed={inWishlist}
        className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-[0.74rem] font-semibold transition ${
          inWishlist
            ? "border-[#a33a32]/45 bg-[#a33a32]/8 text-[#8b322b]"
            : "border-[#b98b43]/45 bg-[#fffaf0] text-[#6f5a36] hover:border-[#c99a42] hover:text-[#061322]"
        }`}
      >
        {pending ? (
          <Loader2 size={15} className="animate-spin" />
        ) : (
          <Heart size={15} fill={inWishlist ? "currentColor" : "none"} />
        )}
        {inWishlist ? "Saved to wishlist" : "Save to wishlist"}
      </button>
      {error && <p className="mt-1 text-[0.65rem] text-[#8f322b]">{error}</p>}
    </div>
  );
}
