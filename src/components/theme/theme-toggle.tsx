"use client";

import { Clock, Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/theme/theme-provider";
import type { ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";

const options: Array<{
  value: ThemePreference;
  label: string;
  description: string;
  icon: typeof Sun;
}> = [
  {
    value: "auto",
    label: "Auto",
    description: "Automatic theme (Light 7 AM–7 PM, Dark 7 PM–7 AM)",
    icon: Clock,
  },
  {
    value: "light",
    label: "Light",
    description: "Light theme (Royal Ivory)",
    icon: Sun,
  },
  {
    value: "dark",
    label: "Dark",
    description: "Dark theme (Midnight Cosmic)",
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
  const { preference, resolvedTheme, mounted, setPreference } = useTheme();
  const activePreference: ThemePreference = mounted ? preference : "auto";

  if (variant === "compact") {
    const order: ThemePreference[] = ["auto", "light", "dark"];
    const nextPref = order[(order.indexOf(activePreference) + 1) % order.length];
    const CurrentIcon =
      activePreference === "auto"
        ? Clock
        : activePreference === "light"
          ? Sun
          : Moon;
    const currentLabel =
      activePreference === "auto"
        ? `Theme: Auto (${mounted ? resolvedTheme : "scheduled"}). Switch to Light`
        : activePreference === "light"
          ? "Theme: Light. Switch to Dark"
          : "Theme: Dark. Switch to Auto";

    return (
      <button
        type="button"
        onClick={() => setPreference(nextPref)}
        aria-label={currentLabel}
        title={currentLabel}
        data-testid="theme-toggle-compact"
        className={cn(
          "grid h-10 w-10 shrink-0 place-items-center rounded-full border border-theme-border-soft text-theme-header-text transition hover:border-theme-border hover:bg-theme-border-soft/30",
          className,
        )}
      >
        <CurrentIcon size={17} strokeWidth={1.7} />
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Theme preference"
      data-testid="theme-toggle-segmented"
      className={cn(
        "inline-flex items-center rounded-full border border-theme-border-soft bg-theme-surface-dark/70 p-0.5 backdrop-blur-sm",
        className,
      )}
    >
      {options.map((opt) => {
        const Icon = opt.icon;
        const selected = activePreference === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => setPreference(opt.value)}
            aria-pressed={selected}
            aria-label={opt.description}
            title={
              opt.value === "auto" && mounted
                ? `${opt.description} — currently ${resolvedTheme}`
                : opt.description
            }
            data-theme-option={opt.value}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[0.72rem] font-medium transition-colors",
              selected
                ? "bg-theme-primary text-theme-primary-text shadow-sm"
                : "text-theme-header-muted hover:text-theme-header-text",
            )}
          >
            <Icon size={13} strokeWidth={1.85} aria-hidden="true" />
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
