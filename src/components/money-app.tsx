"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format, startOfMonth } from "date-fns";
import {
  ArrowSquareOut,
  CircleNotch,
  DownloadSimple,
  EnvelopeSimple,
  MagnifyingGlass,
  Moon,
  PencilSimple,
  Plus,
  SignOut,
  Sun,
  TerminalWindow,
  WarningCircle,
} from "@phosphor-icons/react";
import { useTheme } from "next-themes";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { AppShell } from "./app-shell";
import { ConnectScreen } from "./connect-screen";
import {
  formatIdr,
  MoneyTransactionModal,
} from "./money-transaction-modal";
import { MoneyCommandBar } from "./money-command-bar";
import { useLocale } from "./providers";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { APPLE_SPRING_SNAPPY } from "@/lib/springs";
import type {
  CreateMoneyTransactionInput,
  MoneyLedgerResponse,
  MoneyTransaction,
  MoneyTransactionSource,
  MoneyTransactionType,
  SessionStatus,
  UpdateMoneyTransactionInput,
} from "@/lib/types";
import { cn, parseDateOnly, toDateOnlyString } from "@/lib/utils";

interface MoneyAppProps {
  initialSession: SessionStatus;
  authError?: string | null;
}

type RangeKey = "7d" | "14d" | "30d" | "month" | "all";

class UnauthorizedError extends Error {}
class MissingScopeError extends Error {}

function formatCompactIdr(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}jt`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}rb`;
  return `${sign}${abs}`;
}

export function MoneyApp({ initialSession, authError }: MoneyAppProps) {
  const { locale, setLocale, t } = useLocale();
  const { resolvedTheme, setTheme } = useTheme();
  const queryClient = useQueryClient();

  const [mounted, setMounted] = React.useState(false);
  const [session, setSession] = React.useState<SessionStatus>(initialSession);
  const [rangeKey, setRangeKey] = React.useState<RangeKey>("30d");
  const [typeFilter, setTypeFilter] = React.useState<"all" | MoneyTransactionType>("all");
  const [sourceFilter, setSourceFilter] = React.useState<"all" | MoneyTransactionSource>("all");
  const [search, setSearch] = React.useState("");
  const [showNet, setShowNet] = React.useState(false);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [modalMode, setModalMode] = React.useState<"create" | "edit">("create");
  const [editingTx, setEditingTx] = React.useState<MoneyTransaction | null>(null);
  const [commandOpen, setCommandOpen] = React.useState(false);
  const [syncingGmail, setSyncingGmail] = React.useState(false);
  const [missingGmailScope, setMissingGmailScope] = React.useState(false);
  const autoSyncedRef = React.useRef(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (session.authenticated) {
          setCommandOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [session.authenticated]);

  const handleAuthRevoked = React.useCallback(() => {
    setSession((prev) => ({ ...prev, authenticated: false, reason: "revoked" }));
  }, []);

  const ledgerQuery = useQuery<MoneyLedgerResponse>({
    queryKey: ["money-ledger"],
    enabled: session.authenticated,
    retry: (failureCount, err) => {
      if (err instanceof UnauthorizedError || err instanceof MissingScopeError) return false;
      return failureCount < 1;
    },
    queryFn: async () => {
      const res = await fetch("/api/money/transactions", { cache: "no-store" });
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
      return (await res.json()) as MoneyLedgerResponse;
    },
  });

  const transactions = React.useMemo(
    () => ledgerQuery.data?.transactions || [],
    [ledgerQuery.data]
  );

  const invalidateLedger = React.useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["money-ledger"] });
    await queryClient.invalidateQueries({ queryKey: ["change-history"] });
  }, [queryClient]);

  const handleSyncGmail = React.useCallback(
    async (silent = false) => {
      if (syncingGmail) return;
      setSyncingGmail(true);
      try {
        const res = await fetch("/api/money/gmail/sync", { method: "POST" });
        if (res.status === 401) {
          handleAuthRevoked();
          return;
        }
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
          importedCount?: number;
        };
        if (res.status === 403 && data.error === "MISSING_GMAIL_SCOPE") {
          setMissingGmailScope(true);
          if (!silent) {
            toast.error(t.moneyGmailMissingScopeTitle);
          }
          return;
        }
        if (!res.ok) {
          if (!silent) {
            toast.error(data.message || t.toastError);
          }
          return;
        }
        setMissingGmailScope(false);
        const count = data.importedCount || 0;
        if (count > 0) {
          toast.success(`${count} ${t.moneyGmailImported}`);
          await invalidateLedger();
        } else if (!silent) {
          toast.success(t.moneyGmailNoNew);
        }
      } catch {
        if (!silent) toast.error(t.toastError);
      } finally {
        setSyncingGmail(false);
      }
    },
    [syncingGmail, handleAuthRevoked, invalidateLedger, t]
  );

  // Silently scan Gmail once per visit after the ledger finishes loading
  React.useEffect(() => {
    if (
      session.authenticated &&
      ledgerQuery.isSuccess &&
      !autoSyncedRef.current
    ) {
      autoSyncedRef.current = true;
      void handleSyncGmail(true);
    }
  }, [session.authenticated, ledgerQuery.isSuccess, handleSyncGmail]);

  // Compute date bounds for the selected range
  const { filteredByRange, chartData } = React.useMemo(() => {
    const today = new Date();
    const todayKey = toDateOnlyString(today);
    let minKey: string | null = null;

    if (rangeKey === "7d") minKey = toDateOnlyString(addDays(today, -6));
    else if (rangeKey === "14d") minKey = toDateOnlyString(addDays(today, -13));
    else if (rangeKey === "30d") minKey = toDateOnlyString(addDays(today, -29));
    else if (rangeKey === "month") minKey = toDateOnlyString(startOfMonth(today));

    const inRange = minKey
      ? transactions.filter((tx) => tx.date >= minKey! && tx.date <= todayKey)
      : transactions;

    const bucketMap = new Map<string, { income: number; expense: number }>();
    for (const tx of inRange) {
      const curr = bucketMap.get(tx.date) || { income: 0, expense: 0 };
      if (tx.type === "income") curr.income += tx.amount;
      else curr.expense += tx.amount;
      bucketMap.set(tx.date, curr);
    }

    const series: Array<{
      date: string;
      label: string;
      income: number;
      expense: number;
      net: number;
    }> = [];

    if (rangeKey !== "all" && minKey) {
      let cursor = parseDateOnly(minKey);
      const end = parseDateOnly(todayKey);
      while (cursor <= end) {
        const key = toDateOnlyString(cursor);
        const bucket = bucketMap.get(key) || { income: 0, expense: 0 };
        series.push({
          date: key,
          label: `${cursor.getDate()} ${t.monthsShort[cursor.getMonth()]}`,
          income: bucket.income,
          expense: bucket.expense,
          net: bucket.income - bucket.expense,
        });
        cursor = addDays(cursor, 1);
      }
    } else {
      const sortedDates = Array.from(bucketMap.keys()).sort((a, b) => a.localeCompare(b));
      for (const key of sortedDates) {
        const d = parseDateOnly(key);
        const bucket = bucketMap.get(key)!;
        series.push({
          date: key,
          label: format(d, "d MMM"),
          income: bucket.income,
          expense: bucket.expense,
          net: bucket.income - bucket.expense,
        });
      }
    }

    return { filteredByRange: inRange, chartData: series };
  }, [transactions, rangeKey, t.monthsShort]);

  const totals = React.useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of filteredByRange) {
      if (tx.type === "income") income += tx.amount;
      else expense += tx.amount;
    }
    return {
      income,
      expense,
      net: income - expense,
      count: filteredByRange.length,
    };
  }, [filteredByRange]);

  const categoryBreakdown = React.useMemo(() => {
    const targetType: MoneyTransactionType = typeFilter === "income" ? "income" : "expense";
    const map = new Map<string, number>();
    let total = 0;
    for (const tx of filteredByRange) {
      if (tx.type !== targetType) continue;
      map.set(tx.category, (map.get(tx.category) || 0) + tx.amount);
      total += tx.amount;
    }
    return {
      type: targetType,
      total,
      items: Array.from(map.entries())
        .map(([category, amount]) => ({
          category,
          amount,
          pct: total > 0 ? Math.round((amount / total) * 100) : 0,
        }))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 6),
    };
  }, [filteredByRange, typeFilter]);

  const visibleLedger = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return filteredByRange.filter((tx) => {
      if (typeFilter !== "all" && tx.type !== typeFilter) return false;
      const txSource: MoneyTransactionSource = tx.source || "manual";
      if (sourceFilter !== "all" && txSource !== sourceFilter) return false;
      if (!q) return true;
      return (
        tx.category.toLowerCase().includes(q) ||
        tx.note.toLowerCase().includes(q) ||
        tx.date.includes(q)
      );
    });
  }, [filteredByRange, typeFilter, sourceFilter, search]);

  const handleCreate = async (input: CreateMoneyTransactionInput) => {
    const res = await fetch("/api/money/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (res.status === 401) {
      handleAuthRevoked();
      throw new Error(t.authExpiredTitle);
    }
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(data.message || t.toastError);
    }
    toast.success(t.moneyToastCreated);
    await invalidateLedger();
  };

  const handleUpdate = async (input: UpdateMoneyTransactionInput) => {
    const { id, ...patch } = input;
    const res = await fetch(`/api/money/transactions/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (res.status === 401) {
      handleAuthRevoked();
      throw new Error(t.authExpiredTitle);
    }
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(data.message || t.toastError);
    }
    toast.success(t.moneyToastUpdated);
    await invalidateLedger();
  };

  const handleDelete = async (tx: MoneyTransaction) => {
    const params = new URLSearchParams({
      summary: tx.note ? `${tx.category}: ${tx.note}` : tx.category,
      category: tx.category,
      details: `${tx.type === "income" ? "+" : "-"}${formatIdr(tx.amount)} (${tx.date})`,
    });
    const res = await fetch(
      `/api/money/transactions/${encodeURIComponent(tx.id)}?${params.toString()}`,
      {
        method: "DELETE",
      }
    );
    if (res.status === 401) {
      handleAuthRevoked();
      throw new Error(t.authExpiredTitle);
    }
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(data.message || t.toastError);
    }
    toast.success(t.moneyToastDeleted);
    await invalidateLedger();
  };

  const handleExportCsv = () => {
    if (transactions.length === 0) return;
    const escape = (val: string | number) => {
      const s = String(val);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = "id,date,type,amount,category,note,createdAt";
    const rows = transactions.map((tx) =>
      [tx.id, tx.date, tx.type, tx.amount, tx.category, tx.note, tx.createdAt]
        .map(escape)
        .join(",")
    );
    const csv = [header, ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cadence-money-${toDateOnlyString(new Date())}.csv`;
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

  const isDark = mounted && resolvedTheme === "dark";
  const incomeStroke = isDark ? "#30d158" : "#248a3d";
  const expenseStroke = isDark ? "#ff453a" : "#ff3b30";
  const netStroke = isDark ? "#98989d" : "#48484a";
  const gridStroke = isDark ? "rgba(84,84,88,0.38)" : "rgba(60,60,67,0.12)";
  const tickColor = isDark ? "#98989d" : "#6e6e73";

  const isMissingScope = ledgerQuery.error instanceof MissingScopeError;
  const ranges: Array<{ key: RangeKey; label: string }> = [
    { key: "7d", label: t.moneyRange7d },
    { key: "14d", label: t.moneyRange14d },
    { key: "30d", label: t.moneyRange30d },
    { key: "month", label: t.moneyRangeMonth },
    { key: "all", label: t.moneyRangeAll },
  ];

  return (
    <AppShell onDisconnect={handleDisconnect}>
      <header className="sticky top-0 z-20 apple-glass">
        <div className="mx-auto max-w-[1440px] px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-[26px] font-semibold tracking-[-0.028em] leading-tight truncate">
                {t.moneyTitle}
              </h1>
              {ledgerQuery.isFetching && !ledgerQuery.isLoading && (
                <CircleNotch size={14} weight="bold" className="animate-spin text-ink-muted" />
              )}
            </div>
            <p className="text-xs text-ink-muted hidden sm:block">{t.moneySubtitle}</p>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 ml-auto">
            {ledgerQuery.data?.spreadsheetUrl && (
              <a
                href={ledgerQuery.data.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-subtle transition-colors"
              >
                <ArrowSquareOut size={14} weight="bold" />
                {t.moneyOpenSheet}
              </a>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={transactions.length === 0}
              onClick={handleExportCsv}
              className="hidden sm:inline-flex h-9"
            >
              <DownloadSimple size={14} weight="bold" />
              {t.moneyExportCsv}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isMissingScope || syncingGmail}
              onClick={() => void handleSyncGmail(false)}
              className="h-9 gap-1.5 rounded-full"
            >
              {syncingGmail ? (
                <CircleNotch size={14} weight="bold" className="animate-spin" />
              ) : (
                <EnvelopeSimple size={14} weight="bold" />
              )}
              <span className="hidden sm:inline">
                {syncingGmail ? t.moneySyncingGmail : t.moneySyncGmail}
              </span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isMissingScope}
              onClick={() => setCommandOpen(true)}
              className="hidden md:inline-flex h-9 gap-2"
            >
              <TerminalWindow size={15} weight="bold" className="text-ink-muted" />
              <span>{t.commandShortcut}</span>
              <kbd className="rounded-md border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                Ctrl K
              </kbd>
            </Button>

            <Button
              type="button"
              size="sm"
              disabled={isMissingScope}
              onClick={() => {
                setModalMode("create");
                setEditingTx(null);
                setModalOpen(true);
              }}
              className="h-9 px-3.5 rounded-full"
            >
              <Plus size={15} weight="bold" />
              <span>{t.moneyAdd}</span>
            </Button>

            {/* Compact mobile utility actions */}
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

      <main className="flex-1 mx-auto w-full max-w-[1440px] px-3 sm:px-6 py-4 pb-24 md:pb-8 flex flex-col gap-5">
        {isMissingScope && (
          <div
            role="alert"
            className="rounded-lg border border-danger/40 bg-danger-soft p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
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
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-md bg-primary px-4 text-xs font-medium text-primary-ink hover:opacity-90 transition-opacity"
            >
              {t.reconnectGoogle}
            </a>
          </div>
        )}

        {missingGmailScope && !isMissingScope && (
          <div
            role="status"
            className="rounded-2xl border border-border-strong bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <EnvelopeSimple size={19} weight="bold" className="shrink-0 mt-0.5 text-accent" />
              <div>
                <p className="text-sm font-semibold text-ink">{t.moneyGmailMissingScopeTitle}</p>
                <p className="mt-0.5 text-xs text-ink-muted leading-relaxed">
                  {t.moneyGmailMissingScopeBody}
                </p>
              </div>
            </div>
            <a
              href="/api/auth/login"
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-full bg-primary px-4 text-xs font-medium text-primary-ink apple-press"
            >
              {t.reconnectGoogle}
            </a>
          </div>
        )}

        {ledgerQuery.isError && !isMissingScope && !(ledgerQuery.error instanceof UnauthorizedError) && (
          <div
            role="alert"
            className="rounded-lg border border-danger/40 bg-danger-soft px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm text-danger"
          >
            <div className="inline-flex items-center gap-2">
              <WarningCircle size={17} weight="bold" />
              <span>
                {ledgerQuery.error instanceof Error ? ledgerQuery.error.message : t.toastError}
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void ledgerQuery.refetch()}
            >
              {t.retry}
            </Button>
          </div>
        )}

        {/* Range selector (iOS segmented control) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Date range"
            className="inline-flex flex-wrap items-center rounded-xl bg-surface-subtle/90 p-0.5 border border-border/60 gap-0.5"
          >
            {ranges.map((item) => {
              const active = rangeKey === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setRangeKey(item.key)}
                  className={cn(
                    "relative isolate h-8 px-2.5 sm:px-3.5 rounded-[9px] text-xs font-medium apple-press cursor-pointer",
                    active ? "text-ink font-semibold" : "text-ink-muted hover:text-ink"
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="money-range-thumb"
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

          <button
            type="button"
            onClick={() => setShowNet((v) => !v)}
            aria-pressed={showNet}
            className={cn(
              "h-8 px-3.5 rounded-full border text-xs font-medium apple-press cursor-pointer",
              showNet
                ? "bg-surface text-ink border-border-strong shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                : "bg-transparent text-ink-muted border-border hover:text-ink"
            )}
          >
            {t.moneyShowNet}
          </button>
        </div>

        {/* Summary KPI row */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="apple-card p-5 flex flex-col gap-1">
            <span className="text-xs font-medium text-ink-muted flex items-center gap-1.5">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: incomeStroke }}
                aria-hidden="true"
              />
              {t.moneyIncome}
            </span>
            <p className="text-[26px] font-semibold tracking-[-0.025em] tabular-nums text-ink mt-1">
              {ledgerQuery.isLoading ? "..." : formatIdr(totals.income)}
            </p>
          </div>

          <div className="apple-card p-5 flex flex-col gap-1">
            <span className="text-xs font-medium text-ink-muted flex items-center gap-1.5">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: expenseStroke }}
                aria-hidden="true"
              />
              {t.moneyExpense}
            </span>
            <p className="text-[26px] font-semibold tracking-[-0.025em] tabular-nums text-ink mt-1">
              {ledgerQuery.isLoading ? "..." : formatIdr(totals.expense)}
            </p>
          </div>

          <div className="apple-card p-5 flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink-muted">{t.moneyNet}</span>
              <span className="text-[11px] font-medium text-ink-muted tabular-nums">
                {totals.count} {t.moneyTransactions}
              </span>
            </div>
            <p
              className={cn(
                "text-[26px] font-semibold tracking-[-0.025em] tabular-nums mt-1",
                totals.net > 0
                  ? "text-system-green"
                  : totals.net < 0
                    ? "text-system-red"
                    : "text-ink"
              )}
            >
              {ledgerQuery.isLoading ? "..." : formatIdr(totals.net)}
            </p>
          </div>
        </section>

        {/* Line chart + Category breakdown */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 apple-card p-5 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-semibold text-ink">{t.moneyChartTitle}</h2>
              <div className="flex items-center gap-4 text-xs text-ink-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: incomeStroke }}
                    aria-hidden="true"
                  />
                  {t.moneyIncome}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: expenseStroke }}
                    aria-hidden="true"
                  />
                  {t.moneyExpense}
                </span>
                {showNet && (
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-0.5 w-3"
                      style={{ backgroundColor: netStroke }}
                      aria-hidden="true"
                    />
                    {t.moneyNet}
                  </span>
                )}
              </div>
            </div>

            {ledgerQuery.isLoading ? (
              <div className="h-[260px] rounded bg-surface-subtle/60 animate-pulse" />
            ) : chartData.length === 0 || filteredByRange.length === 0 ? (
              <div className="h-[260px] flex items-center justify-center rounded-md border border-dashed border-border text-xs text-ink-muted px-4 text-center">
                {t.moneyChartEmpty}
              </div>
            ) : (
              <div className="h-[260px] sm:h-[290px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: tickColor }}
                      axisLine={{ stroke: gridStroke }}
                      tickLine={false}
                      minTickGap={20}
                    />
                    <YAxis
                      tickFormatter={formatCompactIdr}
                      tick={{ fontSize: 11, fill: tickColor }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? "rgba(28,28,30,0.9)" : "rgba(255,255,255,0.92)",
                        backdropFilter: "blur(16px)",
                        borderColor: gridStroke,
                        borderRadius: "14px",
                        fontSize: "12px",
                        color: isDark ? "#f5f5f7" : "#1d1d1f",
                        boxShadow: isDark
                          ? "0 12px 32px rgba(0,0,0,0.45)"
                          : "0 10px 28px rgba(0,0,0,0.1)",
                      }}
                      formatter={(value, name) => {
                        const label =
                          name === "income"
                            ? t.moneyIncome
                            : name === "expense"
                              ? t.moneyExpense
                              : t.moneyNet;
                        return [formatIdr(Number(value || 0)), label];
                      }}
                      labelStyle={{ fontWeight: 600, marginBottom: 4 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="income"
                      stroke={incomeStroke}
                      strokeWidth={2}
                      dot={chartData.length <= 16 ? { r: 2.5 } : false}
                      activeDot={{ r: 4.5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="expense"
                      stroke={expenseStroke}
                      strokeWidth={2}
                      dot={chartData.length <= 16 ? { r: 2.5 } : false}
                      activeDot={{ r: 4.5 }}
                    />
                    {showNet && (
                      <Line
                        type="monotone"
                        dataKey="net"
                        stroke={netStroke}
                        strokeWidth={1.5}
                        strokeDasharray="4 4"
                        dot={false}
                        activeDot={{ r: 3.5 }}
                      />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="apple-card p-5 flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-semibold text-ink">{t.moneyCategoryTitle}</h2>
              <span className="text-[11px] font-mono text-ink-muted">
                {categoryBreakdown.type === "income" ? t.moneyIncome : t.moneyExpense}
              </span>
            </div>

            {categoryBreakdown.items.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-ink-muted py-10 text-center">
                {t.moneyChartEmpty}
              </div>
            ) : (
              <div className="flex flex-col gap-3.5">
                {categoryBreakdown.items.map((item) => (
                  <div key={item.category} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-ink truncate">{item.category}</span>
                      <span className="font-mono text-ink-muted tabular-nums shrink-0">
                        {formatIdr(item.amount)} ({item.pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-surface-subtle overflow-hidden">
                      <div
                        className="h-full rounded-full transition-[width] duration-300"
                        style={{
                          width: `${Math.max(4, item.pct)}%`,
                          backgroundColor:
                            categoryBreakdown.type === "income" ? incomeStroke : expenseStroke,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Continuous transaction ledger */}
        <section className="apple-card overflow-hidden">
          <div className="p-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-ink">{t.moneyLedgerTitle}</h2>
              <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                {t.moneyShowingCount} {visibleLedger.length} {t.moneyOfCount} {transactions.length}
              </span>
              {rangeKey !== "all" && transactions.length > visibleLedger.length && (
                <button
                  type="button"
                  onClick={() => setRangeKey("all")}
                  className="text-[11px] font-medium text-accent hover:underline underline-offset-4 cursor-pointer"
                >
                  {t.moneyShowAllTransactions}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="inline-flex items-center rounded-md border border-border bg-surface-subtle p-0.5">
                {(["all", "expense", "income"] as const).map((key) => {
                  const active = typeFilter === key;
                  const label =
                    key === "all"
                      ? t.moneyFilterAll
                      : key === "expense"
                        ? t.moneyExpense
                        : t.moneyIncome;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTypeFilter(key)}
                      className={cn(
                        "h-7 px-2.5 rounded text-xs font-medium transition-colors cursor-pointer",
                        active
                          ? "bg-surface text-ink border border-border"
                          : "text-ink-muted hover:text-ink border border-transparent"
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <Select
                value={sourceFilter}
                onValueChange={(v) => setSourceFilter(v as "all" | MoneyTransactionSource)}
              >
                <SelectTrigger aria-label="Filter source" className="min-w-[125px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t.historySourceAll}</SelectItem>
                  <SelectItem value="gmail">{t.historySourceGmail}</SelectItem>
                  <SelectItem value="manual">{t.historySourceManual}</SelectItem>
                  <SelectItem value="ai">{t.historySourceAi}</SelectItem>
                </SelectContent>
              </Select>

              <div className="relative flex-1 sm:w-56">
                <MagnifyingGlass
                  size={14}
                  weight="bold"
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted"
                />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t.moneySearchPlaceholder}
                  className="h-9 pl-8 text-xs"
                />
              </div>
            </div>
          </div>

          {ledgerQuery.isLoading ? (
            <div className="p-6 flex flex-col gap-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-11 rounded bg-surface-subtle/60 animate-pulse" />
              ))}
            </div>
          ) : visibleLedger.length === 0 ? (
            <div className="p-10 text-center text-sm text-ink-muted">{t.moneyEmptyLedger}</div>
          ) : (
            <div className="divide-y divide-border overflow-x-auto cadence-scroll">
              {visibleLedger.map((tx) => {
                const isIncome = tx.type === "income";
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => {
                      setModalMode("edit");
                      setEditingTx(tx);
                      setModalOpen(true);
                    }}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-surface-subtle/50 transition-colors cursor-pointer min-h-[56px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={cn(
                          "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-xs font-mono font-semibold",
                          isIncome
                            ? "bg-[#e8f2e7] dark:bg-[#1a291b] text-[#234d26] dark:text-[#b8deb9] border-[#c6dfc4] dark:border-[#2c472e]"
                            : "bg-[#fbe9e8] dark:bg-[#311a1a] text-[#7e2220] dark:text-[#f2bbb9] border-[#ecc7c5] dark:border-[#542c2b]"
                        )}
                      >
                        {isIncome ? "+" : "-"}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-medium text-ink truncate">
                            {tx.category}
                          </span>
                          {tx.source === "gmail" && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                              <EnvelopeSimple size={10} weight="bold" />
                              Gmail
                            </span>
                          )}
                          {tx.source === "ai" && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#af52de]/14 dark:bg-[#bf5af2]/22 px-1.5 py-0.5 text-[10px] font-semibold text-[#6e2294] dark:text-[#e3a8ff]">
                              <TerminalWindow size={10} weight="bold" />
                              AI
                            </span>
                          )}
                          <span className="font-mono text-[11px] text-ink-muted tabular-nums shrink-0">
                            {tx.date}
                          </span>
                        </div>
                        {tx.note && (
                          <p className="text-xs text-ink-muted truncate mt-0.5">{tx.note}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span
                        className={cn(
                          "font-mono text-sm font-semibold tabular-nums",
                          isIncome
                            ? "text-[#234d26] dark:text-[#b8deb9]"
                            : "text-[#7e2220] dark:text-[#f2bbb9]"
                        )}
                      >
                        {isIncome ? `+${formatIdr(tx.amount)}` : `-${formatIdr(tx.amount)}`}
                      </span>
                      <PencilSimple size={14} weight="bold" className="text-ink-muted hidden sm:block" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Mobile sheet link & CSV export */}
          {(ledgerQuery.data?.spreadsheetUrl || transactions.length > 0) && (
            <div className="sm:hidden p-3 border-t border-border flex items-center justify-between gap-2 bg-surface-subtle/30">
              {ledgerQuery.data?.spreadsheetUrl && (
                <a
                  href={ledgerQuery.data.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-xs font-medium text-ink"
                >
                  <ArrowSquareOut size={14} weight="bold" />
                  Sheets
                </a>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={transactions.length === 0}
                onClick={handleExportCsv}
                className="h-9"
              >
                <DownloadSimple size={14} weight="bold" />
                {t.moneyExportCsv}
              </Button>
            </div>
          )}
        </section>
      </main>

      {/* Floating Money AI Command Bar button on mobile */}
      <div className="fixed bottom-20 right-4 z-40 md:hidden">
        <Button
          type="button"
          disabled={isMissingScope}
          onClick={() => setCommandOpen(true)}
          className="h-11 rounded-full px-4 shadow-[0_8px_24px_rgba(0,122,255,0.34)]"
        >
          <TerminalWindow size={18} weight="bold" />
          <span>{t.moneyAiTitle}</span>
        </Button>
      </div>

      <MoneyTransactionModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        mode={modalMode}
        initialTx={editingTx}
        onCreate={handleCreate}
        onUpdate={handleUpdate}
        onDelete={handleDelete}
      />

      <MoneyCommandBar
        open={commandOpen}
        onOpenChange={setCommandOpen}
        agentConfigured={Boolean(session.agentConfigured)}
        onMutated={invalidateLedger}
        onAuthRevoked={handleAuthRevoked}
      />
    </AppShell>
  );
}
