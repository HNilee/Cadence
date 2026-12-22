import { NextRequest, NextResponse } from "next/server";
import { getAppUrl, getGoogleConfig, isCookieSecure, isGoogleAuthConfigured } from "@/lib/env";
import { GOOGLE_CALENDAR_SCOPE } from "@/lib/google-calendar";
import { OAUTH_STATE_COOKIE_NAME } from "@/lib/session";

export async function GET(request: NextRequest) {
  const origin = new URL(request.url).origin;
  const appUrl = getAppUrl(origin);

  if (!isGoogleAuthConfigured()) {
    return NextResponse.redirect(new URL("/?auth_error=unconfigured", appUrl));
  }

  const { clientId } = getGoogleConfig();
  const state = crypto.randomUUID();
  const redirectUri = `${appUrl}/api/auth/callback`;

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_CALENDAR_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });

  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  const response = NextResponse.redirect(authUrl);

  response.cookies.set({
    name: OAUTH_STATE_COOKIE_NAME,
    value: state,
    httpOnly: true,
    secure: isCookieSecure(appUrl),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 10,
  });

  return response;
}
