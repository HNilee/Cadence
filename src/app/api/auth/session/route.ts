import { NextRequest, NextResponse } from "next/server";
import { isGoogleAuthConfigured, isN8nConfigured } from "@/lib/env";
import { AuthRevokedError, ensureFreshSession } from "@/lib/google-calendar";
import {
  attachSessionCookie,
  clearSessionCookie,
  getSessionFromCookies,
} from "@/lib/session";

export async function GET(request: NextRequest) {
  if (!isGoogleAuthConfigured()) {
    return NextResponse.json({
      authenticated: false,
      reason: "unconfigured",
      agentConfigured: isN8nConfigured(),
    });
  }

  const session = await getSessionFromCookies();
  if (!session) {
    return NextResponse.json({
      authenticated: false,
      reason: "missing",
      agentConfigured: isN8nConfigured(),
    });
  }

  try {
    const { session: activeSession, refreshed } = await ensureFreshSession(session);
    const response = NextResponse.json({
      authenticated: true,
      expiresAt: activeSession.expiresAt,
      agentConfigured: isN8nConfigured(),
    });
    if (refreshed) {
      await attachSessionCookie(response, activeSession, request.url);
    }
    return response;
  } catch (error) {
    const reason = error instanceof AuthRevokedError ? "revoked" : "expired";
    const response = NextResponse.json({
      authenticated: false,
      reason,
      agentConfigured: isN8nConfigured(),
    });
    return clearSessionCookie(response, request.url);
  }
}
