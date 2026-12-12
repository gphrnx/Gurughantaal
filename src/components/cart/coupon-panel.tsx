"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Tag, X } from "lucide-react";
import { formatINR } from "@/lib/utils";

type CouponPanelProps = {
  inputId: string;
  appliedCoupon: string | null;
  discountPaise: number;
  quoting: boolean;
  couponError: string;
  onApply: (code: string) => void;
  onRemove: () => void;
};

export function CouponPanel({
  inputId,
  appliedCoupon,
  discountPaise,
  quoting,
  couponError,
  onApply,
  onRemove,
}: CouponPanelProps) {
  const [draft, setDraft] = useState(appliedCoupon ?? "");

  function handleApply() {
    const normalized = draft.trim().toUpperCase().replace(/\s+/g, "");
    onApply(normalized);
  }

  return (
    <div className="mt-4">
      <label
        htmlFor={inputId}
        className="block text-[0.7rem] font-semibold uppercase tracking-[0.1em] text-[#5c5548]"
      >
        Coupon code
      </label>
      <div className="mt-1.5 flex gap-2">
        <div className="relative flex-1">
          <Tag size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8b631f]" />
          <input
            id={inputId}
            value={draft}
            onChange={(event) => setDraft(event.target.value.toUpperCase())}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                handleApply();
              }
            }}
            placeholder="Enter code"
            aria-invalid={Boolean(couponError)}
            className="field !min-h-[42px] !rounded-lg !bg-white/70 !pl-9 text-sm uppercase"
          />
        </div>
        <button
          type="button"
          onClick={handleApply}
          disabled={quoting || !draft.trim()}
          className="btn-outline-dark !min-h-[42px] shrink-0 !rounded-lg !px-4 text-xs disabled:cursor-not-allowed disabled:opacity-50"
        >
          Apply
        </button>
        {appliedCoupon && (
          <button
            type="button"
            onClick={() => {
              setDraft("");
              onRemove();
            }}
            disabled={quoting}
            aria-label={`Remove coupon ${appliedCoupon}`}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-1 rounded-lg border border-[#a33a32]/30 bg-white/70 px-3 text-xs font-semibold text-[#8f322b] transition hover:bg-[#a33a32]/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X size={13} />
            Remove
          </button>
        )}
      </div>

      {quoting && (
        <p className="mt-2 flex items-center gap-1.5 text-[0.68rem] text-[#766b59]">
          <Loader2 size={12} className="animate-spin" /> Updating totals…
        </p>
      )}

      {appliedCoupon && discountPaise > 0 && !couponError && (
        <p className="mt-2 flex items-center gap-1.5 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2 text-[0.72rem] font-medium text-[#285b43]" role="status">
          <CheckCircle2 size={14} className="shrink-0" />
          Coupon <span className="font-semibold">{appliedCoupon}</span> applied — saving{" "}
          {formatINR(discountPaise)}.
        </p>
      )}

      {couponError && (
        <p className="mt-2 rounded-lg bg-[#a33a32]/8 px-3 py-2 text-[0.7rem] leading-5 text-[#8f322b]" role="alert">
          {couponError}
        </p>
      )}
    </div>
  );
}
