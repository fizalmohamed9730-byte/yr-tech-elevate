import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePublicTheme } from "@/hooks/use-public-theme";
import type { PublicThemeMode } from "@/lib/theme";

const OPTIONS: { mode: PublicThemeMode; label: string; Icon: LucideIcon }[] = [
  { mode: "light", label: "Light theme", Icon: Sun },
  { mode: "dark", label: "Dark theme", Icon: Moon },
  { mode: "system", label: "System theme", Icon: Monitor },
];

export function ThemeSwitcher({
  className,
  size = "default",
}: {
  className?: string;
  size?: "default" | "large";
}) {
  const { mode, setMode } = usePublicTheme();

  return (
    <div
      className={cn(
        "yr-theme-switch flex",
        size === "large" && "yr-theme-switch--large",
        className,
      )}
      role="group"
      aria-label="Color theme"
    >
      {OPTIONS.map(({ mode: optionMode, label, Icon }) => {
        const active = mode === optionMode;
        return (
          <button
            key={optionMode}
            type="button"
            onClick={() => setMode(optionMode)}
            aria-label={label}
            aria-pressed={active}
            title={label}
            className={cn("yr-theme-switch__btn", active && "yr-theme-switch__btn--active")}
          >
            <Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2.25} />
          </button>
        );
      })}
    </div>
  );
}
