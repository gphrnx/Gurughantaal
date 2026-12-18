"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

interface AnimatedTaglineProps {
  phrases: string[];
  intervalMs?: number;
  className?: string;
}

/**
 * Smoothly cycles through a list of tagline phrases with a fade-and-slide
 * transition while keeping container height stable via CSS grid layering.
 */
export function AnimatedTagline({
  phrases,
  intervalMs = 3500,
  className,
}: AnimatedTaglineProps) {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (phrases.length <= 1) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % phrases.length);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [phrases.length, intervalMs]);

  return (
    <span className={cn("grid items-center", className)}>
      {phrases.map((phrase, index) => {
        const isActive = index === activeIndex;
        return (
          <span
            key={phrase}
            aria-hidden={!isActive}
            className={cn(
              "col-start-1 row-start-1 transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
              isActive
                ? "translate-y-0 opacity-100"
                : "-translate-y-2 opacity-0 pointer-events-none select-none",
            )}
          >
            {phrase}
          </span>
        );
      })}
    </span>
  );
}
