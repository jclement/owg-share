import { Monitor, Sun, Moon } from "lucide-react";
import { useTheme } from "./ThemeProvider";

const OPTIONS = [
  { value: "system" as const, icon: Monitor, label: "System theme" },
  { value: "light" as const, icon: Sun, label: "Light theme" },
  { value: "dark" as const, icon: Moon, label: "Dark theme" },
];

export function ThemeToggle({ className = "" }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className={`inline-flex items-center gap-0.5 p-0.5 rounded-[10px] bg-surface-2 ${className}`}>
      {OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={theme === opt.value}
          aria-label={opt.label}
          title={opt.label}
          onClick={() => setTheme(opt.value)}
          className={`w-8 h-7 inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
            theme === opt.value ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"
          }`}
        >
          <opt.icon size={14} />
        </button>
      ))}
    </div>
  );
}
