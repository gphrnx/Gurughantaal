"use client";

import Link from "next/link";
import { useEffect } from "react";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app] Unhandled error", { digest: error.digest });
  }, [error]);

  return (
    <div className="cosmic flex min-h-[70vh] items-center justify-center px-4 py-16 text-center">
      <div className="max-w-lg">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-[#c99a42]/55 text-[#e7b65a]">
          <AlertTriangle size={28} strokeWidth={1.3} />
        </span>
        <h1 className="mt-5 font-display text-4xl text-[#f7dfa4]">Something interrupted the ritual</h1>
        <p className="mt-3 text-sm leading-6 text-[#f5e5c8]/65">
          We could not complete that request. Please try again. If the problem continues, contact
          us with the reference below.
        </p>
        {error.digest && (
          <p className="mt-3 text-[0.68rem] uppercase tracking-[0.18em] text-[#f5e5c8]/40">
            Reference: {error.digest}
          </p>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={reset} className="btn-gold">
            <RotateCcw size={15} /> Try Again
          </button>
          <Link href="/" className="btn-outline">
            <Home size={15} /> Return Home
          </Link>
        </div>
      </div>
    </div>
  );
}
