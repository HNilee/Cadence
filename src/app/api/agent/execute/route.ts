import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withGoogleSession } from "@/lib/api-guard";
import { executeProposedAction } from "@/lib/google-calendar";
import { safeLogHistory } from "@/lib/history-sheets";

const actionSchema = z.object({
  id: z.string(),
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
});

const executeSchema = z.object({
  actions: z.array(actionSchema).min(1).max(25),
});

/**
 * Stateless HITL executor: executes user-confirmed actions directly against
 * Google Calendar API without re-invoking the LLM.
 */
export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = executeSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Invalid actions." },
      { status: 400 }
    );
  }

  return withGoogleSession(request, async (session) => {
    const results: Array<{
      id: string;
      type: "CREATE" | "UPDATE" | "DELETE";
      summary: string;
      ok: boolean;
      eventId?: string;
      error?: string;
    }> = [];

    for (const action of parsed.data.actions) {
      try {
        const res = await executeProposedAction(session.accessToken, action);
        results.push({ id: action.id, ...res });
        await safeLogHistory(session.accessToken, session.refreshToken, {
          domain: "calendar",
          action: action.type === "CREATE" ? "ADD" : action.type === "DELETE" ? "DELETE" : "UPDATE",
          source: "ai",
          summary: res.summary,
          category: action.isAllDay ? "All-day" : "Schedule",
          targetId: res.eventId || "",
          details:
            action.reason ||
            (action.start ? `${action.start}${action.end ? ` -> ${action.end}` : ""}` : ""),
        });
      } catch (error) {
        results.push({
          id: action.id,
          type: action.type,
          summary: action.summary,
          ok: false,
          error: error instanceof Error ? error.message : "Action failed",
        });
      }
    }

    const succeeded = results.filter((r) => r.ok).length;
    const failed = results.length - succeeded;

    return NextResponse.json(
      { ok: failed === 0, succeeded, failed, results },
      { status: failed > 0 && succeeded === 0 ? 500 : 200 }
    );
  });
}
