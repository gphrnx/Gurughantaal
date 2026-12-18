"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/theme/theme-provider";
import type { ResolvedTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const options: Array<{
  value: ResolvedTheme;
  label: string;
  icon: typeof Sun;
}> = [
  {
    value: "light",
    label: "Switch to Light theme",
    icon: Sun,
  },
  {
    value: "dark",
    label: "Switch to Dark theme",
    icon: Moon,
  },
];

export function ThemeToggle({
  variant = "segmented",
  className,
}: {
  variant?: "segmented" | "compact";
  className?: string;
}) {
  const { resolvedTheme, mounted, setPreference } = useTheme();
  const activeTheme: ResolvedTheme = mounted ? resolvedTheme : "light";

  if (variant === "compact") {
    const nextTheme: ResolvedTheme = activeTheme === "light" ? "dark" : "light";
    const CurrentIcon = activeTheme === "light" ? Sun : Moon;
    const label =
      activeTheme === "light"
        ? "Light theme active. Switch to Dark theme"
        : "Dark theme active. Switch to Light theme";

    return (
      <button
        type="button"
        onClick={() => setPreference(nextTheme)}
        aria-label={label}
        title={label}
        data-testid="theme-toggle-compact"
        data-theme-hydrated={mounted ? "true" : "false"}
        className={cn(
          "grid h-10 w-10 shrink-0 place-items-center rounded-full border border-theme-border-soft text-theme-header-text transition hover:border-theme-border hover:bg-theme-border-soft/30",
          className,
        )}
      >
        <CurrentIcon size={17} strokeWidth={1.7} aria-hidden="true" />
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Theme preference"
      data-testid="theme-toggle-segmented"
      data-theme-hydrated={mounted ? "true" : "false"}
      className={cn(
        "inline-flex items-center rounded-full border border-theme-border-soft bg-theme-surface-dark/70 p-0.5 backdrop-blur-sm",
        className,
      )}
    >
      {options.map((opt) => {
        const Icon = opt.icon;
        const selected = activeTheme === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => setPreference(opt.value)}
            aria-pressed={selected}
            aria-label={opt.label}
            title={opt.label}
            data-theme-option={opt.value}
            className={cn(
              "grid h-8 w-8 place-items-center rounded-full transition-colors",
              selected
                ? "bg-theme-primary text-theme-primary-text shadow-sm"
                : "text-theme-header-muted hover:text-theme-header-text",
            )}
          >
            <Icon size={15} strokeWidth={1.85} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
