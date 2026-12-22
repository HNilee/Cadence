import { NextRequest, NextResponse } from "next/server";
import { AuthRevokedError, ensureFreshSession, GoogleApiError } from "./google-calendar";
import {
  attachSessionCookie,
  clearSessionCookie,
  getSessionFromCookies,
  type SessionPayload,
} from "./session";

export async function withGoogleSession(
  request: NextRequest,
  handler: (session: SessionPayload) => Promise<NextResponse>
): Promise<NextResponse> {
  const session = await getSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "Not connected to Google Calendar." },
      { status: 401 }
    );
  }

  let activeSession = session;
  let refreshed = false;

  try {
    const ensured = await ensureFreshSession(session);
    activeSession = ensured.session;
    refreshed = ensured.refreshed;

    const response = await handler(activeSession);
    if (refreshed) {
      await attachSessionCookie(response, activeSession, request.url);
    }
    return response;
  } catch (error) {
    if (error instanceof AuthRevokedError) {
      const response = NextResponse.json(
        { error: "AUTH_REVOKED", message: error.message },
        { status: 401 }
      );
      return clearSessionCookie(response, request.url);
    }
    if (error instanceof GoogleApiError) {
      return NextResponse.json(
        { error: "GOOGLE_API_ERROR", message: error.message },
        { status: error.status }
      );
    }
    console.error("[cadence] API error:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Unexpected server error." },
      { status: 500 }
    );
  }
}
