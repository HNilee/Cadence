"use client";

import * as React from "react";
import { CalendarBlank, Moon, Sun, WarningCircle } from "@phosphor-icons/react";
import { useTheme } from "next-themes";
import { useLocale } from "./providers";
import { Button } from "./ui/button";
import type { SessionStatus } from "@/lib/types";

interface ConnectScreenProps {
  session?: SessionStatus;
  authError?: string | null;
}

export function ConnectScreen({ session, authError }: ConnectScreenProps) {
  const { locale, setLocale, t } = useLocale();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const isExpired = session?.reason === "revoked" || session?.reason === "expired";
  const isUnconfigured = session?.reason === "unconfigured" || authError === "unconfigured";

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <header className="w-full border-b border-border">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-ink">
              <CalendarBlank size={18} weight="bold" />
            </span>
            <span className="font-serif text-xl tracking-tight font-medium">{t.appName}</span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t.toggleLocale}
              onClick={() => setLocale(locale === "id" ? "en" : "id")}
              className="font-mono text-xs h-10 px-3"
            >
              {locale === "id" ? "EN" : "ID"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t.toggleTheme}
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            >
              {mounted && resolvedTheme === "dark" ? (
                <Sun size={18} weight="bold" />
              ) : (
                <Moon size={18} weight="bold" />
              )}
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 py-16 sm:py-24 w-full">
          {(isExpired || isUnconfigured || authError) && (
            <div
              role="alert"
              className="mb-8 rounded-lg border border-danger/40 bg-danger-soft p-4 flex items-start gap-3"
            >
              <WarningCircle size={18} weight="bold" className="shrink-0 mt-0.5 text-danger" />
              <div className="text-sm">
                <p className="font-semibold text-danger">
                  {isUnconfigured
                    ? t.authUnconfiguredTitle
                    : isExpired
                      ? t.authExpiredTitle
                      : `${t.authErrorPrefix} ${authError}`}
                </p>
                <p className="mt-1 text-ink-secondary leading-relaxed">
                  {isUnconfigured ? t.authUnconfiguredBody : t.authExpiredBody}
                </p>
              </div>
            </div>
          )}

          <h1 className="font-serif text-4xl sm:text-5xl font-medium tracking-tight leading-[1.1] text-ink max-w-2xl">
            {t.heroHeadline}
          </h1>

          <p className="mt-5 text-base sm:text-lg text-ink-secondary leading-relaxed max-w-2xl">
            {t.heroBody}
          </p>

          <div className="mt-8 flex flex-col sm:flex-row sm:items-center gap-4">
            <a
              href="/api/auth/login"
              className="inline-flex h-11 items-center justify-center gap-2.5 rounded-md bg-primary px-6 text-sm font-medium text-primary-ink hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas w-full sm:w-auto"
            >
              <CalendarBlank size={18} weight="bold" />
              {isExpired ? t.reconnectGoogle : t.connectGoogle}
            </a>
            <span className="font-mono text-xs text-ink-muted">{t.privacyNote}</span>
          </div>

          <div className="mt-14 pt-8 border-t border-border grid grid-cols-1 sm:grid-cols-3 gap-6 sm:gap-8">
            {t.heroFeatures.map((item) => (
              <div key={item.title} className="flex flex-col gap-1.5">
                <h2 className="text-sm font-semibold text-ink">{item.title}</h2>
                <p className="text-sm text-ink-muted leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
