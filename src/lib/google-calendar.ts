import { getGoogleConfig } from "./env";
import { needsRefresh, type SessionPayload } from "./session";
import type {
  AgentProposedAction,
  CalendarEvent,
  CreateEventInput,
  UpdateEventInput,
} from "./types";

export const GOOGLE_CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";
export const GOOGLE_DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const GOOGLE_GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const GOOGLE_OAUTH_SCOPES = `${GOOGLE_CALENDAR_SCOPE} ${GOOGLE_DRIVE_FILE_SCOPE} ${GOOGLE_GMAIL_READONLY_SCOPE}`;
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_CALENDAR_API = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export class AuthRevokedError extends Error {
  constructor(message = "Google OAuth token expired or revoked") {
    super(message);
    this.name = "AuthRevokedError";
  }
}

export class GoogleApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "GoogleApiError";
    this.status = status;
  }
}

// Deduplicate concurrent token refreshes for the same refresh token inside a server instance.
const inflightRefreshes = new Map<string, Promise<SessionPayload>>();

export async function refreshGoogleAccessToken(session: SessionPayload): Promise<SessionPayload> {
  const existing = inflightRefreshes.get(session.refreshToken);
  if (existing) {
    return existing;
  }

  const refreshPromise = (async () => {
    const { clientId, clientSecret } = getGoogleConfig();
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: session.refreshToken,
      grant_type: "refresh_token",
    });

    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      cache: "no-store",
    });

    if (!res.ok) {
      let errCode = "";
      try {
        const json = (await res.json()) as { error?: string };
        errCode = json.error || "";
      } catch {
        // Ignore JSON parse failure
      }
      if (res.status === 400 || res.status === 401 || errCode === "invalid_grant") {
        throw new AuthRevokedError("Session expired or revoked. Please reconnect Google Calendar.");
      }
      throw new GoogleApiError(res.status, `Token refresh failed (${res.status})`);
    }

    const data = (await res.json()) as {
      access_token: string;
      expires_in: number;
      refresh_token?: string;
    };

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || session.refreshToken,
      expiresAt: Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
    };
  })().finally(() => {
    inflightRefreshes.delete(session.refreshToken);
  });

  inflightRefreshes.set(session.refreshToken, refreshPromise);
  return refreshPromise;
}

export async function ensureFreshSession(session: SessionPayload): Promise<{
  session: SessionPayload;
  refreshed: boolean;
}> {
  if (!needsRefresh(session)) {
    return { session, refreshed: false };
  }
  const updated = await refreshGoogleAccessToken(session);
  return { session: updated, refreshed: true };
}

function buildRemindersPayload(reminderMinutes?: number | null) {
  if (reminderMinutes === undefined || reminderMinutes === null) {
    return { useDefault: true };
  }
  if (reminderMinutes <= 0) {
    return { useDefault: false, overrides: [] };
  }
  return {
    useDefault: false,
    overrides: [{ method: "popup" as const, minutes: Math.round(reminderMinutes) }],
  };
}

function buildEventBody(input: Partial<CreateEventInput>) {
  const body: Record<string, unknown> = {};

  if (input.summary !== undefined) body.summary = input.summary;
  if (input.description !== undefined) body.description = input.description;
  if (input.location !== undefined) body.location = input.location;
  if (input.colorId !== undefined) body.colorId = input.colorId || null;

  if (input.start !== undefined) {
    body.start = input.isAllDay
      ? { date: input.start }
      : { dateTime: input.start, timeZone: input.timeZone || undefined };
  }
  if (input.end !== undefined) {
    body.end = input.isAllDay
      ? { date: input.end }
      : { dateTime: input.end, timeZone: input.timeZone || undefined };
  }
  if (input.reminderMinutes !== undefined) {
    body.reminders = buildRemindersPayload(input.reminderMinutes);
  }

  return body;
}

async function googleFetch(url: string, accessToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });

  if (res.status === 401) {
    throw new AuthRevokedError("Google Calendar access token rejected.");
  }

  if (!res.ok) {
    let message = `Google Calendar API error (${res.status})`;
    try {
      const data = (await res.json()) as { error?: { message?: string } };
      if (data.error?.message) {
        message = data.error.message;
      }
    } catch {
      // keep default
    }
    throw new GoogleApiError(res.status, message);
  }

  if (res.status === 204) {
    return null;
  }

  return res.json();
}

export async function listCalendarEvents(
  accessToken: string,
  timeMin: string,
  timeMax: string
): Promise<CalendarEvent[]> {
  const params = new URLSearchParams({
    timeMin,
    timeMax,
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "500",
  });

  const data = (await googleFetch(
    `${GOOGLE_CALENDAR_API}?${params.toString()}`,
    accessToken
  )) as { items?: CalendarEvent[] } | null;

  return (data?.items || []).filter((item) => item.status !== "cancelled");
}

export async function createCalendarEvent(
  accessToken: string,
  input: CreateEventInput
): Promise<CalendarEvent> {
  const body = buildEventBody(input);
  return (await googleFetch(GOOGLE_CALENDAR_API, accessToken, {
    method: "POST",
    body: JSON.stringify(body),
  })) as CalendarEvent;
}

export async function updateCalendarEvent(
  accessToken: string,
  input: UpdateEventInput
): Promise<CalendarEvent> {
  const targetId =
    input.recurringScope === "series" && input.recurringEventId
      ? input.recurringEventId
      : input.id;

  const body = buildEventBody(input);
  return (await googleFetch(`${GOOGLE_CALENDAR_API}/${encodeURIComponent(targetId)}`, accessToken, {
    method: "PATCH",
    body: JSON.stringify(body),
  })) as CalendarEvent;
}

export async function deleteCalendarEvent(
  accessToken: string,
  eventId: string
): Promise<void> {
  await googleFetch(`${GOOGLE_CALENDAR_API}/${encodeURIComponent(eventId)}`, accessToken, {
    method: "DELETE",
  });
}

export async function executeProposedAction(
  accessToken: string,
  action: AgentProposedAction
): Promise<{ ok: boolean; eventId?: string; summary: string; type: AgentProposedAction["type"] }> {
  if (action.type === "CREATE") {
    if (!action.start || !action.end) {
      throw new Error("Missing start/end time for CREATE action");
    }
    const created = await createCalendarEvent(accessToken, {
      summary: action.summary,
      description: action.description,
      location: action.location,
      isAllDay: Boolean(action.isAllDay),
      start: action.start,
      end: action.end,
      timeZone: action.timeZone,
      reminderMinutes: action.reminderMinutes,
    });
    return { ok: true, eventId: created.id, summary: created.summary || action.summary, type: "CREATE" };
  }

  if (action.type === "UPDATE") {
    const targetId = action.eventId || action.recurringEventId;
    if (!targetId) {
      throw new Error("Missing eventId for UPDATE action");
    }
    const updated = await updateCalendarEvent(accessToken, {
      id: targetId,
      summary: action.summary,
      description: action.description,
      location: action.location,
      isAllDay: action.isAllDay,
      start: action.start,
      end: action.end,
      timeZone: action.timeZone,
      reminderMinutes: action.reminderMinutes,
    });
    return { ok: true, eventId: updated.id, summary: updated.summary || action.summary, type: "UPDATE" };
  }

  const deleteId = action.eventId || action.recurringEventId;
  if (!deleteId) {
    throw new Error("Missing eventId for DELETE action");
  }
  await deleteCalendarEvent(accessToken, deleteId);
  return { ok: true, eventId: deleteId, summary: action.summary, type: "DELETE" };
}
