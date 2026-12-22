"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, startOfDay } from "date-fns";
import {
  ArrowSquareOut,
  CalendarBlank,
  CircleNotch,
  DownloadSimple,
  EnvelopeSimple,
  MagnifyingGlass,
  Moon,
  SignOut,
  Sun,
  TerminalWindow,
  Wallet,
  WarningCircle,
} from "@phosphor-icons/react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { AppShell } from "./app-shell";
import { ConnectScreen } from "./connect-screen";
import { useLocale } from "./providers";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { APPLE_SPRING_SNAPPY } from "@/lib/springs";
import type {
  HistoryAction,
  HistoryDomain,
  HistoryEntry,
  HistoryResponse,
  HistorySource,
  SessionStatus,
} from "@/lib/types";
import { cn, toDateOnlyString } from "@/lib/utils";

interface HistoryAppProps {
  initialSession: SessionStatus;
  authError?: string | null;
}

type DomainFilter = "all" | HistoryDomain;
type ViewMode = "all" | "category";
type ActionFilter = "all" | HistoryAction;
type SourceFilter = "all" | HistorySource;
type RangeFilter = "all" | "today" | "7d" | "30d";

class UnauthorizedError extends Error {}
class MissingScopeError extends Error {}

function formatTimestamp(iso: string, locale: "id" | "en"): string {
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return iso;
  }
}

export function HistoryApp({ initialSession, authError }: HistoryAppProps) {
  const { locale, setLocale, t } = useLocale();
  const { resolvedTheme, setTheme } = useTheme();
  const queryClient = useQueryClient();

  const [mounted, setMounted] = React.useState(false);
  const [session, setSession] = React.useState<SessionStatus>(initialSession);
  const [domainFilter, setDomainFilter] = React.useState<DomainFilter>("all");
  const [viewMode, setViewMode] = React.useState<ViewMode>("all");
  const [actionFilter, setActionFilter] = React.useState<ActionFilter>("all");
  const [sourceFilter, setSourceFilter] = React.useState<SourceFilter>("all");
  const [rangeFilter, setRangeFilter] = React.useState<RangeFilter>("all");
  const [search, setSearch] = React.useState("");

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const handleAuthRevoked = React.useCallback(() => {
    setSession((prev) => ({ ...prev, authenticated: false, reason: "revoked" }));
  }, []);

  const historyQuery = useQuery<HistoryResponse>({
    queryKey: ["change-history"],
    enabled: session.authenticated,
    retry: (count, err) => {
      if (err instanceof UnauthorizedError || err instanceof MissingScopeError) return false;
      return count < 1;
    },
    queryFn: async () => {
      const res = await fetch("/api/history", { cache: "no-store" });
      if (res.status === 401) {
        handleAuthRevoked();
        throw new UnauthorizedError("Session expired");
      }
      if (res.status === 403) {
        const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        if (data.error === "MISSING_DRIVE_SCOPE") {
          throw new MissingScopeError(data.message || t.moneyMissingScopeBody);
        }
        throw new Error(data.message || t.toastError);
      }
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(data.message || t.toastError);
      }
      return (await res.json()) as HistoryResponse;
    },
  });

  const entries = React.useMemo(() => historyQuery.data?.entries || [], [historyQuery.data]);

  const filteredEntries = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = new Date();
    let minMs = 0;
    if (rangeFilter === "today") minMs = startOfDay(now).getTime();
    else if (rangeFilter === "7d") minMs = startOfDay(addDays(now, -6)).getTime();
    else if (rangeFilter === "30d") minMs = startOfDay(addDays(now, -29)).getTime();

    return entries.filter((entry) => {
      if (domainFilter !== "all" && entry.domain !== domainFilter) return false;
      if (actionFilter !== "all" && entry.action !== actionFilter) return false;
      if (sourceFilter !== "all" && entry.source !== sourceFilter) return false;
      if (minMs > 0) {
        const ts = new Date(entry.timestamp).getTime();
        if (Number.isNaN(ts) || ts < minMs) return false;
      }
      if (!q) return true;
      return (
        entry.summary.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.details.toLowerCase().includes(q)
      );
    });
  }, [entries, domainFilter, actionFilter, sourceFilter, rangeFilter, search]);

  const groupedByCategory = React.useMemo(() => {
    const map = new Map<string, HistoryEntry[]>();
    for (const entry of filteredEntries) {
      const key =
        domainFilter === "all"
          ? `${entry.domain === "calendar" ? t.historyDomainCalendar : t.historyDomainMoney} / ${entry.category}`
          : entry.category;
      const list = map.get(key) || [];
      list.push(entry);
      map.set(key, list);
    }
    return Array.from(map.entries()).sort((a, b) => b[1].length - a[1].length);
  }, [filteredEntries, domainFilter, t.historyDomainCalendar, t.historyDomainMoney]);

  const handleExportCsv = () => {
    if (filteredEntries.length === 0) return;
    const escape = (val: string) =>
      /[",\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
    const header = "id,timestamp,domain,action,source,summary,category,targetId,details";
    const rows = filteredEntries.map((e) =>
      [e.id, e.timestamp, e.domain, e.action, e.source, e.summary, e.category, e.targetId, e.details]
        .map(escape)
        .join(",")
    );
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cadence-history-${toDateOnlyString(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDisconnect = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    queryClient.clear();
    setSession((prev) => ({ ...prev, authenticated: false, reason: "missing" }));
    toast.success(t.toastDisconnected);
  };

  if (!session.authenticated) {
    return <ConnectScreen session={session} authError={authError} />;
  }

  const isMissingScope = historyQuery.error instanceof MissingScopeError;

  const actionMeta = (action: HistoryAction) => {
    if (action === "ADD") {
      return {
        label: t.historyActionAdd,
        cls: "bg-[#34c759]/14 dark:bg-[#30d158]/20 text-[#176b2c] dark:text-[#7ee89a] border-[#34c759]/24",
      };
    }
    if (action === "DELETE") {
      return {
        label: t.historyActionDelete,
        cls: "bg-[#ff3b30]/12 dark:bg-[#ff453a]/20 text-[#a6140c] dark:text-[#ff9c96] border-[#ff3b30]/24",
      };
    }
    return {
      label: t.historyActionUpdate,
      cls: "bg-[#ff9500]/15 dark:bg-[#ff9f0a]/22 text-[#8a4d00] dark:text-[#ffd07a] border-[#ff9500]/26",
    };
  };

  const renderEntryRow = (entry: HistoryEntry) => {
    const meta = actionMeta(entry.action);
    const isMoney = entry.domain === "money";
    return (
      <div
        key={entry.id}
        className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
      >
        <div className="flex items-start gap-3 min-w-0">
          <span
            className={cn(
              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border mt-0.5",
              isMoney
                ? "bg-[#34c759]/12 dark:bg-[#30d158]/16 border-[#34c759]/20 text-system-green"
                : "bg-accent-soft border-accent/20 text-accent"
            )}
          >
            {isMoney ? <Wallet size={15} weight="bold" /> : <CalendarBlank size={15} weight="bold" />}
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                  meta.cls
                )}
              >
                {meta.label}
              </span>
              <span className="text-[11px] font-medium text-ink-muted px-1.5 py-0.5 rounded-md bg-surface-subtle">
                {entry.category}
              </span>
              {entry.source === "ai" && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-accent px-1.5 py-0.5 rounded-md bg-accent-soft">
                  <TerminalWindow size={10} weight="bold" />
                  AI
                </span>
              )}
              {entry.source === "gmail" && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#176b2c] dark:text-[#7ee89a] px-1.5 py-0.5 rounded-md bg-[#34c759]/14 dark:bg-[#30d158]/20">
                  <EnvelopeSimple size={10} weight="bold" />
                  Gmail
                </span>
              )}
            </div>

            <p className="text-sm font-medium text-ink mt-1 break-words">{entry.summary}</p>
            {entry.details && (
              <p className="text-xs text-ink-muted font-mono tabular-nums mt-0.5 break-words">
                {entry.details}
              </p>
            )}
          </div>
        </div>

        <span className="text-[11px] font-mono text-ink-muted tabular-nums shrink-0 pl-11 sm:pl-0">
          {formatTimestamp(entry.timestamp, locale)}
        </span>
      </div>
    );
  };

  return (
    <AppShell onDisconnect={handleDisconnect}>
      <header className="sticky top-0 z-20 apple-glass">
        <div className="mx-auto max-w-[1440px] px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-[26px] font-semibold tracking-[-0.028em] leading-tight truncate">
                {t.historyTitle}
              </h1>
              {historyQuery.isFetching && !historyQuery.isLoading && (
                <CircleNotch size={14} weight="bold" className="animate-spin text-ink-muted" />
              )}
            </div>
            <p className="text-xs text-ink-muted hidden sm:block">{t.historySubtitle}</p>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 ml-auto">
            {historyQuery.data?.spreadsheetUrl && (
              <a
                href={historyQuery.data.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface/90 px-3 text-xs font-medium text-ink hover:bg-surface-subtle apple-press"
              >
                <ArrowSquareOut size={14} weight="bold" />
                {t.moneyOpenSheet}
              </a>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={filteredEntries.length === 0}
              onClick={handleExportCsv}
              className="hidden sm:inline-flex h-9"
            >
              <DownloadSimple size={14} weight="bold" />
              {t.moneyExportCsv}
            </Button>

            <div className="flex md:hidden items-center gap-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t.toggleLocale}
                onClick={() => setLocale(locale === "id" ? "en" : "id")}
                className="h-9 w-9 font-mono text-xs"
              >
                {locale === "id" ? "EN" : "ID"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t.toggleTheme}
                onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
                className="h-9 w-9"
              >
                {mounted && resolvedTheme === "dark" ? (
                  <Sun size={16} weight="bold" />
                ) : (
                  <Moon size={16} weight="bold" />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t.disconnect}
                onClick={() => void handleDisconnect()}
                className="h-9 w-9 text-ink-muted"
              >
                <SignOut size={16} weight="bold" />
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-[1440px] px-3 sm:px-6 py-4 pb-24 md:pb-8 flex flex-col gap-4">
        {isMissingScope && (
          <div
            role="alert"
            className="rounded-2xl border border-danger/30 bg-danger-soft p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3">
              <WarningCircle size={20} weight="bold" className="shrink-0 mt-0.5 text-danger" />
              <div>
                <p className="text-sm font-semibold text-danger">{t.moneyMissingScopeTitle}</p>
                <p className="mt-1 text-xs sm:text-sm text-ink-secondary leading-relaxed">
                  {t.moneyMissingScopeBody}
                </p>
              </div>
            </div>
            <a
              href="/api/auth/login"
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-primary px-5 text-xs font-medium text-primary-ink apple-press"
            >
              {t.reconnectGoogle}
            </a>
          </div>
        )}

        {/* Domain & View Mode segmented controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            role="group"
            aria-label="History domain"
            className="inline-flex items-center rounded-xl bg-surface-subtle/90 p-0.5 border border-border/60"
          >
            {(
              [
                { key: "all", label: t.historyDomainAll },
                { key: "calendar", label: t.historyDomainCalendar },
                { key: "money", label: t.historyDomainMoney },
              ] as const
            ).map((item) => {
              const active = domainFilter === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDomainFilter(item.key)}
                  className={cn(
                    "relative isolate h-8 px-3 sm:px-3.5 rounded-[9px] text-xs font-medium apple-press cursor-pointer",
                    active ? "text-ink font-semibold" : "text-ink-muted hover:text-ink"
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="history-domain-thumb"
                      transition={APPLE_SPRING_SNAPPY}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[9px] apple-thumb z-0"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="History view mode"
            className="inline-flex items-center rounded-xl bg-surface-subtle/90 p-0.5 border border-border/60"
          >
            {(
              [
                { key: "all", label: t.historyViewAll },
                { key: "category", label: t.historyViewCategory },
              ] as const
            ).map((item) => {
              const active = viewMode === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setViewMode(item.key)}
                  className={cn(
                    "relative isolate h-8 px-3 sm:px-3.5 rounded-[9px] text-xs font-medium apple-press cursor-pointer",
                    active ? "text-ink font-semibold" : "text-ink-muted hover:text-ink"
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="history-mode-thumb"
                      transition={APPLE_SPRING_SNAPPY}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[9px] apple-thumb z-0"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Filter bar */}
        <div className="apple-card p-3 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <MagnifyingGlass
              size={14}
              weight="bold"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.historySearchPlaceholder}
              className="h-9 pl-8 text-xs"
            />
          </div>

          <Select value={actionFilter} onValueChange={(v) => setActionFilter(v as ActionFilter)}>
            <SelectTrigger aria-label="Filter action" className="min-w-[120px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.historyActionAll}</SelectItem>
              <SelectItem value="ADD">{t.historyActionAdd}</SelectItem>
              <SelectItem value="UPDATE">{t.historyActionUpdate}</SelectItem>
              <SelectItem value="DELETE">{t.historyActionDelete}</SelectItem>
            </SelectContent>
          </Select>

          <Select value={sourceFilter} onValueChange={(v) => setSourceFilter(v as SourceFilter)}>
            <SelectTrigger aria-label="Filter source" className="min-w-[125px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.historySourceAll}</SelectItem>
              <SelectItem value="manual">{t.historySourceManual}</SelectItem>
              <SelectItem value="ai">{t.historySourceAi}</SelectItem>
              <SelectItem value="gmail">{t.historySourceGmail}</SelectItem>
            </SelectContent>
          </Select>

          <Select value={rangeFilter} onValueChange={(v) => setRangeFilter(v as RangeFilter)}>
            <SelectTrigger aria-label="Filter range" className="min-w-[110px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.historyRangeAll}</SelectItem>
              <SelectItem value="today">{t.historyRangeToday}</SelectItem>
              <SelectItem value="7d">{t.historyRange7d}</SelectItem>
              <SelectItem value="30d">{t.historyRange30d}</SelectItem>
            </SelectContent>
          </Select>

          <span className="font-mono text-[11px] text-ink-muted tabular-nums px-2 ml-auto">
            {filteredEntries.length} {t.historyItemsCount}
          </span>
        </div>

        {/* Content list */}
        {historyQuery.isLoading ? (
          <div className="apple-card p-5 flex flex-col gap-2.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-14 rounded-xl bg-surface-subtle/60 animate-pulse" />
            ))}
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="apple-card p-10 text-center text-sm text-ink-muted">
            {t.historyEmpty}
          </div>
        ) : viewMode === "all" ? (
          <div className="apple-card overflow-hidden divide-y divide-border/70">
            {filteredEntries.map(renderEntryRow)}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {groupedByCategory.map(([categoryName, items]) => (
              <section key={categoryName} className="apple-card overflow-hidden">
                <div className="px-4 py-2.5 border-b border-border/70 bg-surface-subtle/40 flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-[0.04em] text-ink-secondary">
                    {categoryName}
                  </h2>
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                    {items.length} {t.historyItemsCount}
                  </span>
                </div>
                <div className="divide-y divide-border/70">{items.map(renderEntryRow)}</div>
              </section>
            ))}
          </div>
        )}
      </main>
    </AppShell>
  );
}
