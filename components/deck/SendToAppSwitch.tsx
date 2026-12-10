"use client";

// One connected app a deck can be sent to (partner game clients such as
// Cintari): its mark, and the on/off switch. Shared by the deck list cards
// and deck Settings → "Send to".

import { cn } from "@/lib/utils";

export interface SendToApp {
  client_id: string;
  name: string;
  /** The app's site host. */
  site: string | null;
}

function isCintari(app: Pick<SendToApp, "name" | "site">): boolean {
  const site = app.site?.toLowerCase() ?? "";
  return site === "cintari.net" || site.endsWith(".cintari.net") || app.name.trim().toLowerCase() === "cintari";
}

/**
 * The app's logo when we have one (Cintari's wordmark, on a dark chip because
 * the silver lettering disappears on a light card), else its name.
 */
export function SendToAppMark({ app, className }: { app: Pick<SendToApp, "name" | "site">; className?: string }) {
  if (isCintari(app)) {
    return (
      <span className={cn("inline-flex shrink-0 items-center rounded bg-gray-900 px-1.5 py-1", className)}>
        <img src="/partners/cintari-wordmark.webp" alt="Cintari" className="h-4 w-auto object-contain" />
      </span>
    );
  }
  return <span className={cn("min-w-0 truncate", className)}>{app.name}</span>;
}

export function SendToAppSwitch({ app, checked, disabled, onChange }: {
  app: Pick<SendToApp, "name">;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      role="switch"
      type="button"
      aria-checked={checked}
      aria-label={`Send this deck to ${app.name}`}
      title={checked ? `Stop sending to ${app.name}` : `Send to ${app.name}`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-wait",
        checked ? "bg-green-500 dark:bg-green-600" : "bg-gray-300 dark:bg-gray-600",
      )}
    >
      <span
        className={cn(
          "pointer-events-none flex h-5 w-5 items-center justify-center rounded-full bg-white text-xs font-bold text-green-700 shadow-md transition-transform duration-200",
          checked ? "translate-x-5" : "translate-x-0",
        )}
        aria-hidden
      >
        {checked ? "✓" : ""}
      </span>
    </button>
  );
}
