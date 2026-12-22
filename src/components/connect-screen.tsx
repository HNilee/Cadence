"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { CalendarBlank, Moon, Sun, WarningCircle } from "@phosphor-icons/react";
import { useTheme } from "next-themes";
import { useLocale } from "./providers";
import { CadenceLogo } from "./cadence-logo";
import { Button } from "./ui/button";
import { APPLE_SPRING } from "@/lib/springs";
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
      <header className="sticky top-0 z-20 apple-glass">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border bg-surface text-ink shadow-[0_1px_4px_rgba(0,0,0,0.06)]">
              <CadenceLogo size={20} />
            </span>
            <span className="text-[17px] tracking-[-0.025em] font-semibold">{t.appName}</span>
          </div>

          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t.toggleLocale}
              onClick={() => setLocale(locale === "id" ? "en" : "id")}
              className="font-mono text-xs h-9 px-3 rounded-full"
            >
              {locale === "id" ? "EN" : "ID"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t.toggleTheme}
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              className="h-9 w-9 rounded-full"
            >
              {mounted && resolvedTheme === "dark" ? (
                <Sun size={17} weight="bold" />
              ) : (
                <Moon size={17} weight="bold" />
              )}
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={APPLE_SPRING}
          className="mx-auto max-w-3xl px-4 sm:px-6 py-16 sm:py-24 w-full"
        >
          {(isExpired || isUnconfigured || authError) && (
            <div
              role="alert"
              className="mb-8 rounded-2xl border border-danger/25 bg-danger-soft p-4 flex items-start gap-3"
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

          <h1 className="text-4xl sm:text-[56px] font-semibold tracking-[-0.032em] leading-[1.06] text-ink max-w-2xl">
            {t.heroHeadline}
          </h1>

          <p className="mt-5 text-[17px] sm:text-[19px] text-ink-secondary leading-[1.47] tracking-[-0.008em] max-w-2xl">
            {t.heroBody}
          </p>

          <div className="mt-8 flex flex-col sm:flex-row sm:items-center gap-4">
            <a
              href="/api/auth/login"
              className="inline-flex h-12 items-center justify-center gap-2.5 rounded-full bg-primary px-7 text-[15px] font-medium text-primary-ink shadow-[0_4px_14px_rgba(0,122,255,0.28)] hover:opacity-92 apple-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas w-full sm:w-auto"
            >
              <CalendarBlank size={18} weight="bold" />
              {isExpired ? t.reconnectGoogle : t.connectGoogle}
            </a>
            <span className="font-mono text-xs text-ink-muted">{t.privacyNote}</span>
          </div>

          <div className="mt-14 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {t.heroFeatures.map((item) => (
              <div key={item.title} className="apple-card p-5 flex flex-col gap-1.5">
                <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-ink">
                  {item.title}
                </h2>
                <p className="text-[13px] text-ink-muted leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </motion.div>
      </main>
    </div>
  );
}
