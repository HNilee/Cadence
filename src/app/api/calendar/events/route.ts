import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withGoogleSession } from "@/lib/api-guard";
import { createCalendarEvent, listCalendarEvents } from "@/lib/google-calendar";
import { safeLogHistory } from "@/lib/history-sheets";
import { EVENT_COLOR_OPTIONS } from "@/lib/colors";

function getCalendarCategory(colorId?: string, isAllDay?: boolean): string {
  if (colorId) {
    const found = EVENT_COLOR_OPTIONS.find((opt) => opt.id === colorId);
    if (found) return found.labelEn;
  }
  return isAllDay ? "All-day" : "Schedule";
}

const createEventSchema = z.object({
  summary: z.string().trim().min(1).max(250),
  description: z.string().max(4000).optional(),
  location: z.string().max(500).optional(),
  isAllDay: z.boolean(),
  start: z.string().min(1),
  end: z.string().min(1),
  timeZone: z.string().optional(),
  colorId: z.string().optional(),
  reminderMinutes: z.number().int().min(0).max(40320).nullable().optional(),
});

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const timeMin = searchParams.get("timeMin");
  const timeMax = searchParams.get("timeMax");

  if (!timeMin || !timeMax) {
    return NextResponse.json(
      { error: "INVALID_RANGE", message: "timeMin and timeMax are required." },
      { status: 400 }
    );
  }

  return withGoogleSession(request, async (session) => {
    const events = await listCalendarEvents(session.accessToken, timeMin, timeMax);
    return NextResponse.json({ events });
  });
}

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createEventSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Invalid input." },
      { status: 400 }
    );
  }

  return withGoogleSession(request, async (session) => {
    const event = await createCalendarEvent(session.accessToken, parsed.data);
    await safeLogHistory(session.accessToken, session.refreshToken, {
      domain: "calendar",
      action: "ADD",
      source: "manual",
      summary: event.summary || parsed.data.summary,
      category: getCalendarCategory(parsed.data.colorId, parsed.data.isAllDay),
      targetId: event.id,
      details: `${parsed.data.start} -> ${parsed.data.end}${
        parsed.data.location ? ` | ${parsed.data.location}` : ""
      }`,
    });
    return NextResponse.json({ event }, { status: 201 });
  });
}
