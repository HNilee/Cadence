import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withGoogleSession } from "@/lib/api-guard";
import { deleteCalendarEvent, updateCalendarEvent } from "@/lib/google-calendar";
import { safeLogHistory } from "@/lib/history-sheets";
import { EVENT_COLOR_OPTIONS } from "@/lib/colors";

const patchEventSchema = z.object({
  summary: z.string().trim().min(1).max(250).optional(),
  description: z.string().max(4000).optional(),
  location: z.string().max(500).optional(),
  isAllDay: z.boolean().optional(),
  start: z.string().min(1).optional(),
  end: z.string().min(1).optional(),
  timeZone: z.string().optional(),
  colorId: z.string().optional(),
  reminderMinutes: z.number().int().min(0).max(40320).nullable().optional(),
  recurringScope: z.enum(["instance", "series"]).optional(),
  recurringEventId: z.string().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ eventId: string }> }
) {
  const { eventId } = await context.params;
  if (!eventId) {
    return NextResponse.json({ error: "INVALID_ID", message: "eventId is required." }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = patchEventSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Invalid input." },
      { status: 400 }
    );
  }

  return withGoogleSession(request, async (session) => {
    const event = await updateCalendarEvent(session.accessToken, {
      id: decodeURIComponent(eventId),
      ...parsed.data,
    });
    const colorLabel = parsed.data.colorId
      ? EVENT_COLOR_OPTIONS.find((opt) => opt.id === parsed.data.colorId)?.labelEn
      : undefined;
    await safeLogHistory(session.accessToken, session.refreshToken, {
      domain: "calendar",
      action: "UPDATE",
      source: "manual",
      summary: event.summary || parsed.data.summary || decodeURIComponent(eventId),
      category: colorLabel || (parsed.data.isAllDay ? "All-day" : "Schedule"),
      targetId: event.id,
      details: parsed.data.start
        ? `${parsed.data.start}${parsed.data.end ? ` -> ${parsed.data.end}` : ""}`
        : parsed.data.location || "",
    });
    return NextResponse.json({ event });
  });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ eventId: string }> }
) {
  const { eventId } = await context.params;
  if (!eventId) {
    return NextResponse.json({ error: "INVALID_ID", message: "eventId is required." }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope");
  const recurringEventId = searchParams.get("recurringEventId");
  const targetId = scope === "series" && recurringEventId ? recurringEventId : decodeURIComponent(eventId);

  return withGoogleSession(request, async (session) => {
    await deleteCalendarEvent(session.accessToken, targetId);
    await safeLogHistory(session.accessToken, session.refreshToken, {
      domain: "calendar",
      action: "DELETE",
      source: "manual",
      summary: searchParams.get("summary") || targetId,
      category: scope === "series" ? "Recurring series" : "Schedule",
      targetId,
      details: scope === "series" ? "Deleted entire recurring series" : "Deleted event",
    });
    return NextResponse.json({ ok: true, id: targetId });
  });
}
