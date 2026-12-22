"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  CircleNotch,
  PaperPlaneRight,
  TerminalWindow,
  WarningCircle,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { useLocale } from "./providers";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Button } from "./ui/button";
import { Input, Textarea } from "./ui/input";
import type { AgentProposedAction, AgentResponse } from "@/lib/types";
import { cn, getLocalTimezone, toIsoWithOffset } from "@/lib/utils";

interface CommandBarProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentConfigured: boolean;
  onMutated: () => Promise<void>;
  onAuthRevoked: () => void;
}

function formatActionTime(action: AgentProposedAction, locale: "id" | "en"): string {
  if (!action.start) return "";
  if (action.isAllDay) return action.start;
  try {
    const start = new Date(action.start);
    const fmt = new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-US", {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    if (!action.end) return fmt.format(start);
    const end = new Date(action.end);
    const timeEnd = new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(end);
    return `${fmt.format(start)} - ${timeEnd}`;
  } catch {
    return action.start;
  }
}

export function CommandBar({
  open,
  onOpenChange,
  agentConfigured,
  onMutated,
  onAuthRevoked,
}: CommandBarProps) {
  const { locale, t } = useLocale();
  const [prompt, setPrompt] = React.useState("");
  const [contextHistory, setContextHistory] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [executing, setExecuting] = React.useState(false);
  const [response, setResponse] = React.useState<AgentResponse | null>(null);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [replyText, setReplyText] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    // Keep any pending confirmation alive until resolved or cleared.
  }, [open]);

  const resetAll = () => {
    setResponse(null);
    setSelectedIds(new Set());
    setContextHistory([]);
    setReplyText("");
    setPrompt("");
  };

  const sendPrompt = async (textToSend: string, priorContext: string[] = []) => {
    const trimmed = textToSend.trim();
    if (!trimmed) return;

    setLoading(true);
    setResponse(null);

    const combinedPrompt =
      priorContext.length > 0
        ? `${priorContext.join("\n")}\nUser clarification: ${trimmed}`
        : trimmed;

    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: combinedPrompt,
          currentDateTime: toIsoWithOffset(new Date()),
          timezone: getLocalTimezone(),
          locale,
          conversationId: priorContext.length > 0 ? response?.conversationId : undefined,
        }),
      });

      if (res.status === 401) {
        onAuthRevoked();
        onOpenChange(false);
        return;
      }

      const data = (await res.json()) as AgentResponse;
      setResponse(data);

      if (data.status === "EXECUTED") {
        toast.success(data.message || t.commandExecuted);
        await onMutated();
        setPrompt("");
        setContextHistory([]);
      } else if (data.status === "REQUIRES_CONFIRMATION" && data.proposedActions) {
        setSelectedIds(new Set(data.proposedActions.map((a) => a.id)));
      } else if (data.status === "NEEDS_INFO") {
        setContextHistory([...priorContext, trimmed]);
        setReplyText("");
      }
    } catch {
      setResponse({
        status: "ERROR",
        message: t.toastError,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async () => {
    if (!response?.proposedActions?.length) return;
    const chosen = response.proposedActions.filter((a) => selectedIds.has(a.id));
    if (chosen.length === 0) return;

    setExecuting(true);
    try {
      const res = await fetch("/api/agent/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actions: chosen }),
      });

      if (res.status === 401) {
        onAuthRevoked();
        onOpenChange(false);
        return;
      }

      const data = (await res.json()) as {
        ok: boolean;
        succeeded: number;
        failed: number;
        results?: Array<{ ok: boolean; error?: string; summary: string }>;
      };

      await onMutated();

      if (data.failed > 0 && data.succeeded === 0) {
        const firstErr = data.results?.find((r) => !r.ok)?.error || t.toastError;
        toast.error(firstErr);
        setResponse({ status: "ERROR", message: firstErr });
        return;
      }

      toast.success(t.commandExecuted);
      resetAll();
      onOpenChange(false);
    } catch {
      toast.error(t.toastError);
    } finally {
      setExecuting(false);
    }
  };

  const toggleAction = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const badgeLabel = (type: AgentProposedAction["type"]) => {
    if (type === "DELETE") return t.commandActionDelete;
    if (type === "UPDATE") return t.commandActionUpdate;
    return t.commandActionCreate;
  };

  const badgeClass = (type: AgentProposedAction["type"]) => {
    if (type === "DELETE") return "bg-danger-soft text-danger border-danger/30";
    if (type === "UPDATE")
      return "bg-[#faf0d7] dark:bg-[#2d2514] text-[#6b4800] dark:text-[#f0d28c] border-[#e8d29c] dark:border-[#4d3e1e]";
    return "bg-[#e8f2e7] dark:bg-[#1a291b] text-[#234d26] dark:text-[#b8deb9] border-[#c6dfc4] dark:border-[#2c472e]";
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="inline-flex items-center gap-2 text-xl font-semibold tracking-[-0.02em]">
            <TerminalWindow size={20} weight="bold" className="text-ink-muted" />
            {t.commandModalTitle}
          </DialogTitle>
          <DialogDescription>{t.commandModalDesc}</DialogDescription>
        </DialogHeader>

        {!agentConfigured && (
          <div className="mt-4 rounded-md border border-border bg-surface-subtle p-3 text-xs text-ink-secondary flex items-start gap-2">
            <WarningCircle size={16} weight="bold" className="shrink-0 mt-0.5 text-accent" />
            <span>{t.commandNotConfigured}</span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendPrompt(prompt);
          }}
          className="mt-4 flex flex-col gap-3"
        >
          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t.commandInputPlaceholder}
            disabled={loading || executing}
            autoFocus
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void sendPrompt(prompt);
              }
            }}
            className="min-h-[78px]"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-ink-muted font-mono hidden sm:block">
              <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5">
                Ctrl
              </kbd>{" "}
              +{" "}
              <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5">
                Enter
              </kbd>
            </div>
            <div className="flex items-center gap-2 ml-auto">
              {(response || contextHistory.length > 0) && (
                <Button type="button" variant="ghost" size="sm" onClick={resetAll}>
                  {t.commandCancelBtn}
                </Button>
              )}
              <Button type="submit" disabled={loading || executing || !prompt.trim()}>
                {loading ? (
                  <>
                    <CircleNotch size={15} weight="bold" className="animate-spin" />
                    {t.commandRunning}
                  </>
                ) : (
                  <>
                    <PaperPlaneRight size={15} weight="bold" />
                    {t.commandSend}
                  </>
                )}
              </Button>
            </div>
          </div>
        </form>

        {!response && !loading && (
          <div className="mt-4 pt-4 border-t border-border flex flex-col gap-2">
            {t.commandHintExamples.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => setPrompt(example)}
                className="text-left text-xs text-ink-secondary rounded-md border border-border bg-surface-subtle/50 px-3 py-2 hover:bg-surface-subtle hover:text-ink transition-colors cursor-pointer"
              >
                {example}
              </button>
            ))}
          </div>
        )}

        {response?.status === "EXECUTED" && (
          <div className="mt-4 rounded-md border border-border bg-surface-subtle/70 p-3 text-sm text-ink flex items-start gap-2.5">
            <Check size={16} weight="bold" className="mt-0.5 shrink-0 text-[#234d26] dark:text-[#b8deb9]" />
            <div>
              <p className="font-medium">{response.message}</p>
            </div>
          </div>
        )}

        {response?.status === "NEEDS_INFO" && (
          <div className="mt-4 rounded-md border border-border bg-surface-subtle/70 p-3.5 flex flex-col gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                {t.commandNeedsInfo}
              </p>
              <p className="text-sm text-ink mt-1">{response.message}</p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendPrompt(replyText, contextHistory);
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <Input
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={t.commandReplyPlaceholder}
                disabled={loading}
              />
              <Button type="submit" disabled={loading || !replyText.trim()}>
                {t.commandReplyBtn}
              </Button>
            </form>
          </div>
        )}

        {response?.status === "REQUIRES_CONFIRMATION" && response.proposedActions && (
          <div className="mt-4 rounded-md border border-border-strong bg-surface p-4 flex flex-col gap-3">
            <div>
              <p className="text-sm font-semibold text-ink">{t.commandConfirmTitle}</p>
              <p className="text-xs text-ink-muted mt-0.5">
                {response.message || t.commandConfirmDesc}
              </p>
            </div>

            <div className="flex flex-col gap-2 max-h-60 overflow-y-auto cadence-scroll">
              {response.proposedActions.map((action) => {
                const checked = selectedIds.has(action.id);
                return (
                  <label
                    key={action.id}
                    className={cn(
                      "flex items-start gap-3 rounded-md border p-3 cursor-pointer transition-colors",
                      checked
                        ? "border-ink/40 bg-surface-subtle/70"
                        : "border-border bg-surface hover:bg-surface-subtle/40"
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleAction(action.id)}
                      className="mt-1 h-4 w-4 accent-[#171614] dark:accent-[#f2f1ec] cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium",
                            badgeClass(action.type)
                          )}
                        >
                          {badgeLabel(action.type)}
                        </span>
                        <span className="text-sm font-medium text-ink truncate">
                          {action.summary}
                        </span>
                      </div>
                      {(action.start || action.currentStart) && (
                        <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
                          {formatActionTime(
                            action.start ? action : { ...action, start: action.currentStart, end: action.currentEnd },
                            locale
                          )}
                        </p>
                      )}
                      {action.reason && (
                        <p className="mt-1 text-xs text-ink-secondary">{action.reason}</p>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={resetAll} disabled={executing}>
                {t.commandCancelBtn}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={
                  response.proposedActions.some(
                    (a) => selectedIds.has(a.id) && a.type === "DELETE"
                  )
                    ? "destructive"
                    : "default"
                }
                disabled={executing || selectedIds.size === 0}
                onClick={handleConfirm}
              >
                {executing ? t.commandExecuting : `${t.commandConfirmBtn} (${selectedIds.size})`}
              </Button>
            </div>
          </div>
        )}

        {response?.status === "ERROR" && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-danger/40 bg-danger-soft p-3 text-xs text-danger flex items-start gap-2"
          >
            <WarningCircle size={16} weight="bold" className="shrink-0 mt-0.5" />
            <span>{response.message}</span>
          </div>
        )}
        {response?.conversationId && (
          <div className="mt-3 flex justify-end">
            <Link
              href={`/conversations?id=${encodeURIComponent(response.conversationId)}`}
              onClick={() => onOpenChange(false)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline underline-offset-4"
            >
              {t.openConversationLink}
              <ArrowRight size={13} weight="bold" />
            </Link>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
