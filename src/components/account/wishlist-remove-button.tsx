"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { HeartOff, Loader2 } from "lucide-react";

export function WishlistRemoveButton({ productId }: { productId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/wishlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, action: "remove" }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { message?: string };
        setError(data.message || "Could not update your wishlist.");
        return;
      }
      router.refresh();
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
        onClick={remove}
        disabled={pending}
        className="inline-flex items-center gap-1.5 text-[0.7rem] font-semibold text-[#8b322b] hover:underline disabled:opacity-50"
        aria-label="Remove from wishlist"
      >
        {pending ? <Loader2 size={12} className="animate-spin" /> : <HeartOff size={13} />}
        Remove
      </button>
      {error && <p className="mt-1 text-[0.65rem] text-[#8f322b]">{error}</p>}
    </div>
  );
}
