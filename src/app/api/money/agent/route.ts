import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withGoogleSession } from "@/lib/api-guard";
import { getN8nMoneyConfig, isN8nConfigured } from "@/lib/env";
import {
  createMoneyTransaction,
  deleteMoneyTransaction,
  listMoneyTransactions,
  MissingDriveScopeError,
  updateMoneyTransaction,
} from "@/lib/money-sheets";
import { safeLogHistory } from "@/lib/history-sheets";
import { buildPromptWithContext, safeAppendConversationTurn } from "@/lib/conversations-sheets";
import type { MoneyAgentProposedAction, MoneyAgentResponse } from "@/lib/types";

const moneyAgentRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  currentDateTime: z.string().min(1),
  timezone: z.string().min(1),
  locale: z.enum(["id", "en"]).optional(),
  conversationId: z.string().optional(),
  conversationTitle: z.string().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      })
    )
    .max(20)
    .optional(),
});

const proposedMoneyActionSchema = z.object({
  id: z.string().optional(),
  type: z.enum(["CREATE", "UPDATE", "DELETE"]),
  txId: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  txType: z.enum(["income", "expense"]).optional(),
  amount: z.number().finite().positive().optional(),
  category: z.string().optional(),
  note: z.string().optional(),
  summary: z.string().min(1),
  reason: z.string().optional(),
});

const n8nMoneyResponseSchema = z.object({
  status: z.enum([
    "EXECUTED",
    "READY_TO_EXECUTE",
    "REQUIRES_CONFIRMATION",
    "NEEDS_INFO",
    "ERROR",
  ]),
  message: z.string(),
  executedActions: z.array(proposedMoneyActionSchema).optional(),
  proposedActions: z.array(proposedMoneyActionSchema).optional(),
  errorCode: z.string().optional(),
});

function formatRp(amount?: number, txType?: "income" | "expense"): string {
  if (!amount) return "";
  return `${txType === "income" ? "+" : "-"}Rp ${new Intl.NumberFormat("id-ID").format(
    Math.round(amount)
  )}`;
}

function normalize(actions?: z.infer<typeof proposedMoneyActionSchema>[]): MoneyAgentProposedAction[] | undefined {
  if (!actions) return undefined;
  return actions.map((item, idx) => ({
    ...item,
    id: item.id || `mact-${idx}-${Date.now()}`,
  }));
}

export async function POST(request: NextRequest) {
  if (!isN8nConfigured() && !process.env.N8N_MONEY_WEBHOOK_URL?.trim()) {
    return NextResponse.json(
      {
        status: "ERROR",
        errorCode: "N8N_UNCONFIGURED",
        message:
          "n8n webhook is not configured. Set N8N_MONEY_WEBHOOK_URL (or N8N_WEBHOOK_URL) and N8N_WEBHOOK_SECRET.",
      } satisfies MoneyAgentResponse,
      { status: 503 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { status: "ERROR", message: "Invalid JSON payload." } satisfies MoneyAgentResponse,
      { status: 400 }
    );
  }

  const parsed = moneyAgentRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        status: "ERROR",
        message: parsed.error.issues[0]?.message || "Invalid prompt.",
      } satisfies MoneyAgentResponse,
      { status: 400 }
    );
  }

  return withGoogleSession(request, async (session) => {
    let recentTransactions: Array<{
      id: string;
      date: string;
      type: string;
      amount: number;
      category: string;
      note: string;
    }> = [];

    try {
      const ledger = await listMoneyTransactions(session.accessToken, session.refreshToken);
      recentTransactions = ledger.transactions.slice(0, 40).map((tx) => ({
        id: tx.id,
        date: tx.date,
        type: tx.type,
        amount: tx.amount,
        category: tx.category,
        note: tx.note,
      }));
    } catch (err) {
      if (err instanceof MissingDriveScopeError) {
        return NextResponse.json(
          {
            status: "ERROR",
            errorCode: "MISSING_DRIVE_SCOPE",
            message: err.message,
          } satisfies MoneyAgentResponse,
          { status: 403 }
        );
      }
      throw err;
    }

    const { webhookUrl, webhookSecret } = getN8nMoneyConfig();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);

    try {
      const n8nRes = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.accessToken}`,
          "X-Webhook-Secret": webhookSecret,
        },
        body: JSON.stringify({
          domain: "money",
          prompt: buildPromptWithContext(parsed.data.prompt, parsed.data.history),
          currentDateTime: parsed.data.currentDateTime,
          timezone: parsed.data.timezone,
          locale: parsed.data.locale || "id",
          recentTransactions,
        }),
        signal: controller.signal,
        cache: "no-store",
      });

      if (!n8nRes.ok) {
        return NextResponse.json(
          {
            status: "ERROR",
            errorCode: "N8N_UPSTREAM_ERROR",
            message: `n8n money webhook responded with status ${n8nRes.status}.`,
          } satisfies MoneyAgentResponse,
          { status: 502 }
        );
      }

      const rawJson = await n8nRes.json();
      const validated = n8nMoneyResponseSchema.safeParse(rawJson);
      if (!validated.success) {
        return NextResponse.json(
          {
            status: "ERROR",
            errorCode: "N8N_INVALID_CONTRACT",
            message:
              "n8n did not return a valid Money Tracker action response. Make sure agent-money.json is imported and N8N_MONEY_WEBHOOK_URL points to it.",
          } satisfies MoneyAgentResponse,
          { status: 502 }
        );
      }

      const data = validated.data;
      const proposed = normalize(data.proposedActions);

      // Auto-execute unambiguous single CREATE / UPDATE directly against Google Sheets
      if (data.status === "READY_TO_EXECUTE" && proposed?.length === 1) {
        const act = proposed[0];
        if (act.type === "CREATE" && act.date && act.txType && act.amount) {
          const created = await createMoneyTransaction(session.accessToken, session.refreshToken, {
            date: act.date,
            type: act.txType,
            amount: act.amount,
            category: act.category || "Lainnya",
            note: act.note || "",
          });
          await safeLogHistory(session.accessToken, session.refreshToken, {
            domain: "money",
            action: "ADD",
            source: "ai",
            summary: created.note ? `${created.category}: ${created.note}` : created.category,
            category: created.category,
            targetId: created.id,
            details: `${formatRp(created.amount, created.type)} (${created.date})`,
          });
          const savedConvId = await safeAppendConversationTurn(
            session.accessToken,
            session.refreshToken,
            {
              conversationId: parsed.data.conversationId,
              title: parsed.data.conversationTitle,
              domain: "money",
              userPrompt: parsed.data.prompt,
              assistantMessage: data.message,
              status: "EXECUTED",
              actions: [{ ...act, txId: created.id }],
            }
          );
          return NextResponse.json({
            status: "EXECUTED",
            message: data.message,
            executedActions: [{ ...act, txId: created.id }],
            conversationId: savedConvId,
          } satisfies MoneyAgentResponse);
        }

        if (act.type === "UPDATE" && act.txId) {
          const updated = await updateMoneyTransaction(session.accessToken, session.refreshToken, {
            id: act.txId,
            date: act.date,
            type: act.txType,
            amount: act.amount,
            category: act.category,
            note: act.note,
          });
          await safeLogHistory(session.accessToken, session.refreshToken, {
            domain: "money",
            action: "UPDATE",
            source: "ai",
            summary: updated.note ? `${updated.category}: ${updated.note}` : updated.category,
            category: updated.category,
            targetId: updated.id,
            details: `${formatRp(updated.amount, updated.type)} (${updated.date})`,
          });
          const savedConvId = await safeAppendConversationTurn(
            session.accessToken,
            session.refreshToken,
            {
              conversationId: parsed.data.conversationId,
              title: parsed.data.conversationTitle,
              domain: "money",
              userPrompt: parsed.data.prompt,
              assistantMessage: data.message,
              status: "EXECUTED",
              actions: [{ ...act, txId: updated.id }],
            }
          );
          return NextResponse.json({
            status: "EXECUTED",
            message: data.message,
            executedActions: [{ ...act, txId: updated.id }],
            conversationId: savedConvId,
          } satisfies MoneyAgentResponse);
        }

        // Safety fallback: force confirmation if DELETE slips through as READY_TO_EXECUTE
        if (act.type === "DELETE") {
          const savedConvId = await safeAppendConversationTurn(
            session.accessToken,
            session.refreshToken,
            {
              conversationId: parsed.data.conversationId,
              title: parsed.data.conversationTitle,
              domain: "money",
              userPrompt: parsed.data.prompt,
              assistantMessage: data.message,
              status: "REQUIRES_CONFIRMATION",
              actions: proposed,
            }
          );
          return NextResponse.json({
            status: "REQUIRES_CONFIRMATION",
            message: data.message,
            proposedActions: proposed,
            conversationId: savedConvId,
          } satisfies MoneyAgentResponse);
        }
      }

      // If n8n returned READY_TO_EXECUTE with multiple actions, always pause for HITL confirmation
      if (data.status === "READY_TO_EXECUTE" && proposed && proposed.length > 1) {
        const savedConvId = await safeAppendConversationTurn(
          session.accessToken,
          session.refreshToken,
          {
            conversationId: parsed.data.conversationId,
            title: parsed.data.conversationTitle,
            domain: "money",
            userPrompt: parsed.data.prompt,
            assistantMessage: data.message,
            status: "REQUIRES_CONFIRMATION",
            actions: proposed,
          }
        );
        return NextResponse.json({
          status: "REQUIRES_CONFIRMATION",
          message: data.message,
          proposedActions: proposed,
          conversationId: savedConvId,
        } satisfies MoneyAgentResponse);
      }

      const savedConvId = await safeAppendConversationTurn(
        session.accessToken,
        session.refreshToken,
        {
          conversationId: parsed.data.conversationId,
          title: parsed.data.conversationTitle,
          domain: "money",
          userPrompt: parsed.data.prompt,
          assistantMessage: data.message,
          status: data.status,
          actions:
            data.status === "REQUIRES_CONFIRMATION"
              ? proposed
              : normalize(data.executedActions),
        }
      );

      return NextResponse.json({
        status: data.status,
        message: data.message,
        executedActions: normalize(data.executedActions),
        proposedActions: proposed,
        errorCode: data.errorCode,
        conversationId: savedConvId,
      } satisfies MoneyAgentResponse);
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === "AbortError";
      return NextResponse.json(
        {
          status: "ERROR",
          errorCode: isTimeout ? "N8N_TIMEOUT" : "N8N_UNREACHABLE",
          message: isTimeout
            ? "n8n money agent timed out."
            : "Unable to reach n8n money webhook.",
        } satisfies MoneyAgentResponse,
        { status: 504 }
      );
    } finally {
      clearTimeout(timeoutId);
    }
  });
}

// Keep unused import check satisfied if helper changes
void deleteMoneyTransaction;
