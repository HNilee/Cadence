"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowSquareOut,
  CalendarBlank,
  CaretLeft,
  CircleNotch,
  MagnifyingGlass,
  Moon,
  PaperPlaneRight,
  Plus,
  SignOut,
  Sun,
  Trash,
  Wallet,
  WarningCircle,
} from "@phosphor-icons/react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { AppShell } from "./app-shell";
import { ConnectScreen } from "./connect-screen";
import { formatIdr } from "./money-transaction-modal";
import { useLocale } from "./providers";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { APPLE_SPRING_SNAPPY } from "@/lib/springs";
import type {
  AgentProposedAction,
  AgentResponse,
  ConversationMessage,
  ConversationsListResponse,
  ConversationThreadResponse,
  HistoryDomain,
  MoneyAgentProposedAction,
  MoneyAgentResponse,
  SessionStatus,
} from "@/lib/types";
import { cn, getLocalTimezone, toIsoWithOffset } from "@/lib/utils";

interface ConversationsAppProps {
  initialSession: SessionStatus;
  initialConversationId?: string | null;
}

class UnauthorizedError extends Error {}
class MissingScopeError extends Error {}

function formatRelativeOrShort(iso: string, locale: "id" | "en"): string {
  try {
    const d = new Date(iso);
    const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
    if (diffMin < 1) return locale === "id" ? "Baru saja" : "Just now";
    if (diffMin < 60) return `${diffMin}${locale === "id" ? "m lalu" : "m ago"}`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}${locale === "id" ? "j lalu" : "h ago"}`;
    return new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-US", {
      day: "numeric",
      month: "short",
    }).format(d);
  } catch {
    return "";
  }
}

export function ConversationsApp({
  initialSession,
  initialConversationId,
}: ConversationsAppProps) {
  const { locale, setLocale, t } = useLocale();
  const { resolvedTheme, setTheme } = useTheme();
  const queryClient = useQueryClient();

  const [mounted, setMounted] = React.useState(false);
  const [session, setSession] = React.useState<SessionStatus>(initialSession);
  const [domainFilter, setDomainFilter] = React.useState<"all" | HistoryDomain>("all");
  const [newChatDomain, setNewChatDomain] = React.useState<HistoryDomain>("calendar");
  const [activeId, setActiveId] = React.useState<string | null>(initialConversationId || null);
  const [mobileShowThread, setMobileShowThread] = React.useState<boolean>(
    Boolean(initialConversationId)
  );
  const [search, setSearch] = React.useState("");
  const [draft, setDraft] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [executingMsgId, setExecutingMsgId] = React.useState<string | null>(null);
  const [selectedActionIds, setSelectedActionIds] = React.useState<Record<string, Set<string>>>({});
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const messagesScrollRef = React.useRef<HTMLDivElement>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const autoResizeComposer = React.useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  React.useEffect(() => {
    autoResizeComposer();
  }, [draft, autoResizeComposer]);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const handleAuthRevoked = React.useCallback(() => {
    setSession((prev) => ({ ...prev, authenticated: false, reason: "revoked" }));
  }, []);

  const listQuery = useQuery<ConversationsListResponse>({
    queryKey: ["conversations-list"],
    enabled: session.authenticated,
    retry: (count, err) => {
      if (err instanceof UnauthorizedError || err instanceof MissingScopeError) return false;
      return count < 1;
    },
    queryFn: async () => {
      const res = await fetch("/api/conversations", { cache: "no-store" });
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
      return (await res.json()) as ConversationsListResponse;
    },
  });

  const threadQuery = useQuery<ConversationThreadResponse | null>({
    queryKey: ["conversation-thread", activeId],
    enabled: session.authenticated && Boolean(activeId),
    queryFn: async () => {
      if (!activeId) return null;
      const res = await fetch(`/api/conversations/${encodeURIComponent(activeId)}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        handleAuthRevoked();
        throw new UnauthorizedError("Session expired");
      }
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(t.toastError);
      return (await res.json()) as ConversationThreadResponse;
    },
  });

  const conversations = React.useMemo(
    () => listQuery.data?.conversations || [],
    [listQuery.data]
  );

  const visibleConversations = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (domainFilter !== "all" && c.domain !== domainFilter) return false;
      if (!q) return true;
      return c.title.toLowerCase().includes(q) || c.lastMessage.toLowerCase().includes(q);
    });
  }, [conversations, domainFilter, search]);

  const activeThread = threadQuery.data || null;
  const messages = React.useMemo(() => activeThread?.messages || [], [activeThread]);
  const currentDomain: HistoryDomain = activeThread?.domain || newChatDomain;

  React.useEffect(() => {
    const el = messagesScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages.length, sending]);

  // Pre-select actions on confirmation messages when opened
  React.useEffect(() => {
    setSelectedActionIds((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const msg of messages) {
        if (
          msg.role === "assistant" &&
          msg.status === "REQUIRES_CONFIRMATION" &&
          msg.actions &&
          !next[msg.id]
        ) {
          next[msg.id] = new Set(msg.actions.map((a) => a.id));
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [messages]);

  const startNewChat = () => {
    setActiveId(null);
    setConfirmDeleteId(null);
    setDraft("");
    setMobileShowThread(true);
  };

  const handleSelectConversation = (id: string) => {
    setActiveId(id);
    setConfirmDeleteId(null);
    setMobileShowThread(true);
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const prompt = draft.trim();
    if (!prompt || sending) return;

    setSending(true);
    setDraft("");

    const priorHistory = messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const endpoint = currentDomain === "money" ? "/api/money/agent" : "/api/agent";

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          currentDateTime: toIsoWithOffset(new Date()),
          timezone: getLocalTimezone(),
          locale,
          conversationId: activeId || undefined,
          conversationTitle: activeThread?.title || undefined,
          history: priorHistory,
        }),
      });

      if (res.status === 401) {
        handleAuthRevoked();
        return;
      }

      const data = (await res.json()) as AgentResponse | MoneyAgentResponse;
      if (data.status === "ERROR") {
        toast.error(data.message || t.toastError);
      } else if (data.status === "EXECUTED") {
        toast.success(data.message || t.commandExecuted);
        await queryClient.invalidateQueries({
          queryKey: currentDomain === "money" ? ["money-ledger"] : ["calendar-events"],
        });
      }

      const nextId = data.conversationId || activeId;
      await queryClient.invalidateQueries({ queryKey: ["conversations-list"] });
      if (nextId) {
        setActiveId(nextId);
        await queryClient.invalidateQueries({ queryKey: ["conversation-thread", nextId] });
      }
    } catch {
      toast.error(t.toastError);
      setDraft(prompt);
    } finally {
      setSending(false);
    }
  };

  const handleConfirmMessageActions = async (msg: ConversationMessage) => {
    if (!msg.actions?.length) return;
    const chosenSet = selectedActionIds[msg.id] || new Set<string>();
    const chosen = msg.actions.filter((a) => chosenSet.has(a.id));
    if (chosen.length === 0) return;

    setExecutingMsgId(msg.id);
    const endpoint = msg.domain === "money" ? "/api/money/agent/execute" : "/api/agent/execute";
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actions: chosen }),
      });

      if (res.status === 401) {
        handleAuthRevoked();
        return;
      }

      const data = (await res.json()) as { ok: boolean; succeeded: number; failed: number };
      if (data.succeeded > 0) {
        toast.success(msg.domain === "money" ? t.moneyAiExecuted : t.commandExecuted);
        await queryClient.invalidateQueries({
          queryKey: msg.domain === "money" ? ["money-ledger"] : ["calendar-events"],
        });
      } else {
        toast.error(t.toastError);
      }
    } catch {
      toast.error(t.toastError);
    } finally {
      setExecutingMsgId(null);
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      const res = await fetch(`/api/conversations/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.status === 401) {
        handleAuthRevoked();
        return;
      }
      if (!res.ok) throw new Error();
      setConfirmDeleteId(null);
      if (activeId === id) {
        setActiveId(null);
        setMobileShowThread(false);
      }
      await queryClient.invalidateQueries({ queryKey: ["conversations-list"] });
    } catch {
      toast.error(t.toastError);
    }
  };

  const toggleAction = (msgId: string, actionId: string) => {
    setSelectedActionIds((prev) => {
      const curr = new Set(prev[msgId] || []);
      if (curr.has(actionId)) curr.delete(actionId);
      else curr.add(actionId);
      return { ...prev, [msgId]: curr };
    });
  };

  const handleDisconnect = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    queryClient.clear();
    setSession((prev) => ({ ...prev, authenticated: false, reason: "missing" }));
    toast.success(t.toastDisconnected);
  };

  if (!session.authenticated) {
    return <ConnectScreen session={session} />;
  }

  const isMissingScope = listQuery.error instanceof MissingScopeError;

  const badgeCls = (type: string) => {
    if (type === "DELETE") return "bg-danger-soft text-danger border-danger/30";
    if (type === "UPDATE")
      return "bg-[#ff9500]/15 dark:bg-[#ff9f0a]/22 text-[#8a4d00] dark:text-[#ffd07a] border-[#ff9500]/26";
    return "bg-[#34c759]/14 dark:bg-[#30d158]/20 text-[#176b2c] dark:text-[#7ee89a] border-[#34c759]/24";
  };

  return (
    <AppShell onDisconnect={handleDisconnect} lockedViewport>
      <div className="flex-1 flex flex-col min-h-0 h-full overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
        {/* Top bar */}
        <header className="shrink-0 z-20 apple-glass">
          <div className="px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {mobileShowThread && (
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  aria-label={t.aiBackToList}
                  className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-surface-subtle text-ink apple-press cursor-pointer"
                >
                  <CaretLeft size={18} weight="bold" />
                </button>
              )}
              <h1 className="text-lg sm:text-[22px] font-semibold tracking-[-0.025em] truncate">
                {activeThread && mobileShowThread ? activeThread.title : t.aiPageTitle}
              </h1>
              {activeThread && (
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-accent shrink-0">
                  {t.aiContextActive}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {listQuery.data?.spreadsheetUrl && (
                <a
                  href={listQuery.data.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-surface/90 px-3 text-xs font-medium text-ink hover:bg-surface-subtle apple-press"
                >
                  <ArrowSquareOut size={13} weight="bold" />
                  Sheets
                </a>
              )}
              <Button
                type="button"
                size="sm"
                onClick={startNewChat}
                className="h-8 rounded-full px-3"
              >
                <Plus size={14} weight="bold" />
                <span>{t.aiNewChat}</span>
              </Button>

              <div className="flex md:hidden items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t.toggleLocale}
                  onClick={() => setLocale(locale === "id" ? "en" : "id")}
                  className="h-8 w-8 font-mono text-xs"
                >
                  {locale === "id" ? "EN" : "ID"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t.toggleTheme}
                  onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
                  className="h-8 w-8"
                >
                  {mounted && resolvedTheme === "dark" ? (
                    <Sun size={15} weight="bold" />
                  ) : (
                    <Moon size={15} weight="bold" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t.disconnect}
                  onClick={() => void handleDisconnect()}
                  className="h-8 w-8 text-ink-muted"
                >
                  <SignOut size={15} weight="bold" />
                </Button>
              </div>
            </div>
          </div>
        </header>

        {isMissingScope && (
          <div className="p-3 sm:p-4">
            <div
              role="alert"
              className="rounded-2xl border border-danger/30 bg-danger-soft p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <WarningCircle size={18} weight="bold" className="shrink-0 mt-0.5 text-danger" />
                <div>
                  <p className="text-sm font-semibold text-danger">{t.moneyMissingScopeTitle}</p>
                  <p className="text-xs text-ink-secondary mt-0.5">{t.moneyMissingScopeBody}</p>
                </div>
              </div>
              <a
                href="/api/auth/login"
                className="inline-flex h-9 shrink-0 items-center justify-center rounded-full bg-primary px-4 text-xs font-medium text-primary-ink apple-press"
              >
                {t.reconnectGoogle}
              </a>
            </div>
          </div>
        )}

        {/* Split-pane Gemini-style layout */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Conversation list sidebar */}
          <aside
            className={cn(
              "w-full lg:w-80 shrink-0 h-full overflow-hidden border-r border-border bg-surface/60 flex flex-col min-h-0",
              mobileShowThread ? "hidden lg:flex" : "flex"
            )}
          >
            <div className="shrink-0 p-3 border-b border-border/70 flex flex-col gap-2">
              <div className="relative">
                <MagnifyingGlass
                  size={14}
                  weight="bold"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
                />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t.aiSearchPlaceholder}
                  className="h-9 pl-8 text-xs"
                />
              </div>

              <div className="inline-flex items-center rounded-xl bg-surface-subtle/90 p-0.5 border border-border/60">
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
                        "relative isolate flex-1 h-7 rounded-[8px] text-[11px] font-medium apple-press cursor-pointer",
                        active ? "text-ink font-semibold" : "text-ink-muted hover:text-ink"
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="conv-domain-thumb"
                          transition={APPLE_SPRING_SNAPPY}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-[8px] apple-thumb z-0"
                        />
                      )}
                      <span className="relative z-10">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain cadence-scroll p-2 flex flex-col gap-1">
              {listQuery.isLoading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-16 rounded-xl bg-surface-subtle/60 animate-pulse" />
                ))
              ) : visibleConversations.length === 0 ? (
                <p className="p-6 text-center text-xs text-ink-muted leading-relaxed">
                  {t.aiEmptyList}
                </p>
              ) : (
                visibleConversations.map((conv) => {
                  const active = activeId === conv.conversationId;
                  const isMoney = conv.domain === "money";
                  return (
                    <div
                      key={conv.conversationId}
                      className={cn(
                        "group relative rounded-xl p-2.5 transition-colors border",
                        active
                          ? "bg-surface border-border shadow-[0_1px_4px_rgba(0,0,0,0.06)]"
                          : "bg-transparent border-transparent hover:bg-surface-subtle/60"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectConversation(conv.conversationId)}
                        className="w-full text-left flex items-start gap-2.5 cursor-pointer pr-7"
                      >
                        <span
                          className={cn(
                            "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg mt-0.5",
                            isMoney
                              ? "bg-[#34c759]/14 text-system-green"
                              : "bg-accent-soft text-accent"
                          )}
                        >
                          {isMoney ? (
                            <Wallet size={14} weight="bold" />
                          ) : (
                            <CalendarBlank size={14} weight="bold" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-medium text-ink truncate">{conv.title}</p>
                          <p className="text-[11px] text-ink-muted truncate mt-0.5">
                            {conv.lastMessage}
                          </p>
                          <p className="font-mono text-[10px] text-ink-muted tabular-nums mt-1">
                            {formatRelativeOrShort(conv.updatedAt, locale)}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        aria-label={t.aiDeleteBtn}
                        onClick={() => setConfirmDeleteId(conv.conversationId)}
                        className="absolute right-2 top-2.5 inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-danger-soft hover:text-danger transition-opacity cursor-pointer"
                      >
                        <Trash size={13} weight="bold" />
                      </button>

                      {confirmDeleteId === conv.conversationId && (
                        <div className="mt-2 rounded-lg border border-danger/30 bg-danger-soft p-2 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-danger">
                            {t.aiDeleteConfirm}
                          </span>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              onClick={() => void handleDeleteConversation(conv.conversationId)}
                              className="h-6 px-2 text-[11px]"
                            >
                              {t.aiDeleteBtn}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setConfirmDeleteId(null)}
                              className="h-6 px-2 text-[11px]"
                            >
                              {t.cancel}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* Active chat thread pane */}
          <section
            className={cn(
              "relative flex-1 flex flex-col min-w-0 min-h-0 h-full overflow-hidden bg-canvas",
              mobileShowThread ? "flex" : "hidden lg:flex"
            )}
          >
            <div
              ref={messagesScrollRef}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain cadence-scroll px-3 sm:px-6 pt-5 pb-28"
            >
              <div className="mx-auto max-w-3xl flex flex-col gap-4">
                {!activeId ? (
                  <div className="py-12 sm:py-20 text-center flex flex-col items-center gap-4">
                    <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                      {newChatDomain === "money" ? (
                        <Wallet size={24} weight="bold" />
                      ) : (
                        <CalendarBlank size={24} weight="bold" />
                      )}
                    </span>
                    <div className="max-w-md">
                      <h2 className="text-2xl font-semibold tracking-[-0.025em] text-ink">
                        {t.aiEmptyThreadTitle}
                      </h2>
                      <p className="mt-2 text-sm text-ink-muted leading-relaxed">
                        {t.aiEmptyThreadBody}
                      </p>
                    </div>

                    <div className="inline-flex items-center rounded-xl bg-surface-subtle/90 p-0.5 border border-border/60">
                      {(
                        [
                          { key: "calendar", label: t.historyDomainCalendar },
                          { key: "money", label: t.historyDomainMoney },
                        ] as const
                      ).map((opt) => {
                        const active = newChatDomain === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setNewChatDomain(opt.key)}
                            className={cn(
                              "relative isolate h-9 px-4 rounded-[9px] text-xs font-medium apple-press cursor-pointer",
                              active ? "text-ink font-semibold" : "text-ink-muted hover:text-ink"
                            )}
                          >
                            {active && (
                              <motion.span
                                layoutId="new-chat-domain-thumb"
                                transition={APPLE_SPRING_SNAPPY}
                                aria-hidden="true"
                                className="absolute inset-0 rounded-[9px] apple-thumb z-0"
                              />
                            )}
                            <span className="relative z-10">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-xl">
                      {(newChatDomain === "money" ? t.moneyAiExamples : t.commandHintExamples).map(
                        (example) => (
                          <button
                            key={example}
                            type="button"
                            onClick={() => setDraft(example)}
                            className="apple-card p-3.5 text-left text-xs text-ink-secondary hover:text-ink apple-press cursor-pointer"
                          >
                            {example}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                ) : threadQuery.isLoading ? (
                  <div className="py-12 flex items-center justify-center">
                    <CircleNotch size={20} weight="bold" className="animate-spin text-ink-muted" />
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isUser = msg.role === "user";
                    const hasConfirm =
                      !isUser &&
                      msg.status === "REQUIRES_CONFIRMATION" &&
                      msg.actions &&
                      msg.actions.length > 0;
                    const chosen = selectedActionIds[msg.id] || new Set<string>();

                    return (
                      <div
                        key={msg.id}
                        className={cn("flex flex-col", isUser ? "items-end" : "items-start")}
                      >
                        <div
                          className={cn(
                            "max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed",
                            isUser
                              ? "bg-primary text-primary-ink rounded-br-md"
                              : "apple-card text-ink rounded-bl-md"
                          )}
                        >
                          <p className="whitespace-pre-wrap break-words">{msg.content}</p>

                          {hasConfirm && msg.actions && (
                            <div className="mt-3 pt-3 border-t border-border/70 flex flex-col gap-2">
                              {msg.actions.map((act) => {
                                const isChecked = chosen.has(act.id);
                                const isMoneyAct = msg.domain === "money";
                                const moneyAct = act as MoneyAgentProposedAction;
                                const calAct = act as AgentProposedAction;
                                return (
                                  <label
                                    key={act.id}
                                    className={cn(
                                      "flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer",
                                      isChecked
                                        ? "border-accent/40 bg-accent-soft/40"
                                        : "border-border bg-surface-subtle/40"
                                    )}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={() => toggleAction(msg.id, act.id)}
                                      className="mt-1 h-4 w-4 accent-[#007aff]"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span
                                          className={cn(
                                            "inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold",
                                            badgeCls(act.type)
                                          )}
                                        >
                                          {act.type}
                                        </span>
                                        <span className="text-xs font-medium text-ink">
                                          {act.summary}
                                        </span>
                                      </div>
                                      <p className="font-mono text-[11px] text-ink-muted tabular-nums mt-0.5">
                                        {isMoneyAct
                                          ? `${moneyAct.date || ""} ${
                                              moneyAct.amount ? formatIdr(moneyAct.amount) : ""
                                            }`
                                          : calAct.start || calAct.currentStart || ""}
                                      </p>
                                    </div>
                                  </label>
                                );
                              })}
                              <Button
                                type="button"
                                size="sm"
                                disabled={executingMsgId === msg.id || chosen.size === 0}
                                onClick={() => void handleConfirmMessageActions(msg)}
                                className="mt-1 self-end h-8 rounded-full"
                              >
                                {executingMsgId === msg.id
                                  ? t.commandExecuting
                                  : `${t.commandConfirmBtn} (${chosen.size})`}
                              </Button>
                            </div>
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-ink-muted mt-1 px-1 tabular-nums">
                          {formatRelativeOrShort(msg.createdAt, locale)}
                        </span>
                      </div>
                    );
                  })
                )}

                {sending && (
                  <div className="flex items-start">
                    <div className="apple-card rounded-2xl rounded-bl-md px-4 py-3 text-xs text-ink-muted inline-flex items-center gap-2">
                      <CircleNotch size={14} weight="bold" className="animate-spin" />
                      {t.commandRunning}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Floating Gemini-style pill composer (no bar background) */}
            <form
              onSubmit={handleSend}
              className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-3 sm:px-6 pb-4 pt-6"
            >
              <div className="pointer-events-auto mx-auto max-w-3xl apple-sheet !rounded-[26px] flex items-end gap-2 pl-4 pr-2 py-2 shadow-[0_10px_36px_rgba(0,0,0,0.14)] dark:shadow-[0_12px_40px_rgba(0,0,0,0.5)]">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={t.aiComposerPlaceholder}
                  disabled={sending || isMissingScope}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  className="flex-1 bg-transparent text-sm text-ink placeholder:text-ink-muted leading-6 py-1.5 max-h-[45vh] overflow-y-auto resize-none focus:outline-none disabled:opacity-50 cadence-scroll"
                />
                <Button
                  type="submit"
                  disabled={sending || isMissingScope || !draft.trim()}
                  className="h-9 w-9 rounded-full shrink-0 p-0"
                  aria-label={t.commandSend}
                >
                  {sending ? (
                    <CircleNotch size={16} weight="bold" className="animate-spin" />
                  ) : (
                    <PaperPlaneRight size={16} weight="bold" />
                  )}
                </Button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
