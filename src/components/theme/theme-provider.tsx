"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  THEME_STORAGE_KEY,
  getMsUntilNextTransition,
  isThemePreference,
  readStoredThemePreference,
  resolveTheme,
  writeStoredThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme";

type ThemeContextValue = {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  mounted: boolean;
  setPreference: (preference: ThemePreference) => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  preference: "auto",
  resolvedTheme: "light",
  mounted: false,
  setPreference: () => {},
});

const emptySubscribe = () => () => {};

function subscribePreference(onStoreChange: () => void) {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) {
      onStoreChange();
    }
  };
  const handleLocalChange = () => onStoreChange();

  window.addEventListener("storage", handleStorage);
  window.addEventListener("vasudhaiva-theme-change", handleLocalChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener("vasudhaiva-theme-change", handleLocalChange);
  };
}

function getPreferenceSnapshot(): ThemePreference {
  return readStoredThemePreference();
}

function getServerPreferenceSnapshot(): ThemePreference {
  return "auto";
}

function applyDocumentTheme(
  resolved: ResolvedTheme,
  preference: ThemePreference,
  animate: boolean,
  transitionTimerRef: React.MutableRefObject<number | null>,
) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const previous = root.dataset.theme;

  if (animate && previous && previous !== resolved) {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
    }
    root.dataset.themeTransitioning = "true";
    transitionTimerRef.current = window.setTimeout(() => {
      delete root.dataset.themeTransitioning;
      transitionTimerRef.current = null;
    }, 420);
  }

  root.dataset.theme = resolved;
  root.dataset.themeMode = preference;
  root.style.colorScheme = resolved;

  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", resolved);
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const preference = useSyncExternalStore(
    subscribePreference,
    getPreferenceSnapshot,
    getServerPreferenceSnapshot,
  );
  const [, setTick] = useState(0);
  const transitionTimerRef = useRef<number | null>(null);
  const hasMountedRef = useRef(false);

  const resolvedTheme: ResolvedTheme = mounted ? resolveTheme(preference) : "light";

  // Keep DOM attributes & <meta name="color-scheme"> synchronized and schedule 7 AM / 7 PM transitions.
  useEffect(() => {
    if (!mounted) return;

    const animate = hasMountedRef.current;
    hasMountedRef.current = true;
    applyDocumentTheme(resolveTheme(preference), preference, animate, transitionTimerRef);

    if (preference !== "auto") return;

    let scheduleTimer: number | null = null;
    const scheduleNext = () => {
      if (scheduleTimer !== null) window.clearTimeout(scheduleTimer);
      const delay = getMsUntilNextTransition(new Date());
      scheduleTimer = window.setTimeout(() => {
        applyDocumentTheme(resolveTheme("auto"), "auto", true, transitionTimerRef);
        setTick((n) => n + 1);
        scheduleNext();
      }, delay);
    };

    scheduleNext();

    const handleWake = () => {
      if (document.visibilityState === "hidden") return;
      applyDocumentTheme(resolveTheme("auto"), "auto", true, transitionTimerRef);
      setTick((n) => n + 1);
      scheduleNext();
    };

    document.addEventListener("visibilitychange", handleWake);
    window.addEventListener("focus", handleWake);

    return () => {
      if (scheduleTimer !== null) window.clearTimeout(scheduleTimer);
      document.removeEventListener("visibilitychange", handleWake);
      window.removeEventListener("focus", handleWake);
    };
  }, [mounted, preference]);

  const setPreference = useCallback((next: ThemePreference) => {
    if (!isThemePreference(next)) return;
    writeStoredThemePreference(next);
    window.dispatchEvent(new Event("vasudhaiva-theme-change"));
  }, []);

  return (
    <ThemeContext.Provider value={{ preference, resolvedTheme, mounted, setPreference }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
