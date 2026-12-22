import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withGoogleSession } from "@/lib/api-guard";
import { getN8nConfig, isN8nConfigured } from "@/lib/env";
import { safeLogHistory } from "@/lib/history-sheets";
import { buildPromptWithContext, safeAppendConversationTurn } from "@/lib/conversations-sheets";
import type { AgentProposedAction, AgentResponse } from "@/lib/types";

const agentRequestSchema = z.object({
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

const proposedActionSchema = z.object({
  id: z.string().optional(),
  type: z.enum(["CREATE", "UPDATE", "DELETE"]),
  eventId: z.string().optional(),
  recurringEventId: z.string().optional(),
  summary: z.string().min(1),
  reason: z.string().optional(),
  start: z.string().optional(),
  end: z.string().optional(),
  isAllDay: z.boolean().optional(),
  timeZone: z.string().optional(),
  description: z.string().optional(),
  location: z.string().optional(),
  reminderMinutes: z.number().int().min(0).max(40320).nullable().optional(),
  currentStart: z.string().optional(),
  currentEnd: z.string().optional(),
  currentLocation: z.string().optional(),
});

const n8nResponseSchema = z.object({
  status: z.enum(["EXECUTED", "REQUIRES_CONFIRMATION", "NEEDS_INFO", "ERROR"]),
  message: z.string(),
  executedActions: z.array(proposedActionSchema).optional(),
  proposedActions: z.array(proposedActionSchema).optional(),
  errorCode: z.string().optional(),
});

function normalizeActions(actions?: z.infer<typeof proposedActionSchema>[]): AgentProposedAction[] | undefined {
  if (!actions) return undefined;
  return actions.map((item, idx) => ({
    ...item,
    id: item.id || `act-${idx}-${Date.now()}`,
  }));
}

export async function POST(request: NextRequest) {
  if (!isN8nConfigured()) {
    const body: AgentResponse = {
      status: "ERROR",
      errorCode: "N8N_UNCONFIGURED",
      message:
        "n8n webhook is not configured. Set N8N_WEBHOOK_URL and N8N_WEBHOOK_SECRET in your environment.",
    };
    return NextResponse.json(body, { status: 503 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { status: "ERROR", message: "Invalid JSON payload." } satisfies AgentResponse,
      { status: 400 }
    );
  }

  const parsed = agentRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        status: "ERROR",
        message: parsed.error.issues[0]?.message || "Invalid agent prompt.",
      } satisfies AgentResponse,
      { status: 400 }
    );
  }

  return withGoogleSession(request, async (session) => {
    const { webhookUrl, webhookSecret } = getN8nConfig();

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
          prompt: buildPromptWithContext(parsed.data.prompt, parsed.data.history),
          currentDateTime: parsed.data.currentDateTime,
          timezone: parsed.data.timezone,
          locale: parsed.data.locale || "id",
        }),
        signal: controller.signal,
        cache: "no-store",
      });

      if (!n8nRes.ok) {
        return NextResponse.json(
          {
            status: "ERROR",
            errorCode: "N8N_UPSTREAM_ERROR",
            message: `n8n webhook responded with status ${n8nRes.status}.`,
          } satisfies AgentResponse,
          { status: 502 }
        );
      }

      const rawJson = await n8nRes.json();
      const validated = n8nResponseSchema.safeParse(rawJson);

      if (!validated.success) {
        return NextResponse.json(
          {
            status: "ERROR",
            errorCode: "N8N_INVALID_CONTRACT",
            message: "Unexpected response shape from n8n workflow.",
          } satisfies AgentResponse,
          { status: 502 }
        );
      }

      const normalized: AgentResponse = {
        status: validated.data.status,
        message: validated.data.message,
        executedActions: normalizeActions(validated.data.executedActions),
        proposedActions: normalizeActions(validated.data.proposedActions),
        errorCode: validated.data.errorCode,
      };

      if (normalized.status === "EXECUTED" && normalized.executedActions?.length) {
        for (const act of normalized.executedActions) {
          await safeLogHistory(session.accessToken, session.refreshToken, {
            domain: "calendar",
            action: act.type === "CREATE" ? "ADD" : act.type === "DELETE" ? "DELETE" : "UPDATE",
            source: "ai",
            summary: act.summary,
            category: act.isAllDay ? "All-day" : "Schedule",
            targetId: act.eventId || "",
            details: act.start ? `${act.start}${act.end ? ` -> ${act.end}` : ""}` : normalized.message,
          });
        }
      }

      const savedConvId = await safeAppendConversationTurn(
        session.accessToken,
        session.refreshToken,
        {
          conversationId: parsed.data.conversationId,
          title: parsed.data.conversationTitle,
          domain: "calendar",
          userPrompt: parsed.data.prompt,
          assistantMessage: normalized.message,
          status: normalized.status,
          actions:
            normalized.status === "REQUIRES_CONFIRMATION"
              ? normalized.proposedActions
              : normalized.executedActions,
        }
      );

      if (savedConvId) {
        normalized.conversationId = savedConvId;
      }

      return NextResponse.json(normalized);
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === "AbortError";
      return NextResponse.json(
        {
          status: "ERROR",
          errorCode: isTimeout ? "N8N_TIMEOUT" : "N8N_UNREACHABLE",
          message: isTimeout
            ? "n8n agent timed out while processing the request."
            : "Unable to reach n8n webhook.",
        } satisfies AgentResponse,
        { status: 504 }
      );
    } finally {
      clearTimeout(timeoutId);
    }
  });
}
