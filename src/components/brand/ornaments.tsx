import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function CornerOrnaments() {
  return (
    <>
      {(["tl", "tr", "bl", "br"] as const).map((position) => (
        <svg
          key={position}
          className={cn("corner-ornament", `corner-${position}`)}
          viewBox="0 0 48 48"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M2 46V16C2 8.268 8.268 2 16 2h30"
            stroke="currentColor"
            strokeWidth="1.25"
            opacity=".75"
          />
          <path
            d="M8 42V19a11 11 0 0 1 11-11h23"
            stroke="currentColor"
            strokeWidth=".65"
            opacity=".45"
          />
          <path
            d="M2 24c7.5 0 13 3.8 13 11 0-7.2 5.5-11 13-11-7.5 0-13-3.8-13-11 0 7.2-5.5 11-13 11Z"
            fill="currentColor"
            opacity=".8"
          />
          <circle cx="15" cy="13" r="1.35" fill="currentColor" />
        </svg>
      ))}
    </>
  );
}

export function LotusMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 44" fill="none" aria-hidden="true">
      <path
        d="M32 5c-5.7 5.9-6.9 12.9-3.7 19.3C30.6 20.5 32 15.5 32 5Z"
        stroke="currentColor"
        strokeWidth="1.15"
      />
      <path
        d="M31.7 25.2C26.5 15.4 19.3 12.2 10.7 13.4c2.4 9.6 9.9 14.5 21 11.8Z"
        stroke="currentColor"
        strokeWidth="1.15"
      />
      <path
        d="M32.3 25.2c5.2-9.8 12.4-13 21-11.8-2.4 9.6-9.9 14.5-21 11.8Z"
        stroke="currentColor"
        strokeWidth="1.15"
      />
      <path
        d="M22.3 31.1c-1.6-7.1 1.5-12.5 9.7-16.1 1.2 8.2-2.1 13.8-9.7 16.1Z"
        stroke="currentColor"
        strokeWidth="1.15"
      />
      <path
        d="M41.7 31.1c1.6-7.1-1.5-12.5-9.7-16.1-1.2 8.2 2.1 13.8 9.7 16.1Z"
        stroke="currentColor"
        strokeWidth="1.15"
      />
      <path
        d="M16 32.3c3.9-1.8 7.2-1.9 10.4-.5 2.2 1 3.7 2.4 5.5 4.4 1.8-2 3.4-3.4 5.6-4.4 3.2-1.4 6.5-1.3 10.4.5"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeLinecap="round"
      />
      <path
        d="M8 40.5c8.2-.4 14.5-2.8 19.8-7.3 2.2-1.9 4.4-1.9 6.6 0 5.3 4.5 11.8 6.9 21.6 7.3"
        stroke="currentColor"
        strokeWidth="1.05"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function OrnamentDivider({
  className,
  tone = "gold",
  children,
}: {
  className?: string;
  tone?: "gold" | "dark";
  children?: ReactNode;
}) {
  return (
    <div className={cn("flex items-center gap-3", className)} aria-hidden={!children}>
      <span
        className={cn(
          "h-px flex-1",
          tone === "gold"
            ? "bg-gradient-to-r from-transparent to-[#c99a42]"
            : "bg-gradient-to-r from-transparent to-[#8d6b35]",
        )}
      />
      {children ?? <LotusMark className={cn("h-5 w-8", tone === "gold" ? "text-[#d4a653]" : "text-[#8d6b35]")} />}
      <span
        className={cn(
          "h-px flex-1",
          tone === "gold"
            ? "bg-gradient-to-l from-transparent to-[#c99a42]"
            : "bg-gradient-to-l from-transparent to-[#8d6b35]",
        )}
      />
    </div>
  );
}

export function SectionFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cn("relative overflow-hidden", className)}>
      <CornerOrnaments />
      {children}
    </section>
  );
}
