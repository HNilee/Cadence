import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { getAppUrl, getGoogleConfig, isCookieSecure } from "@/lib/env";
import { attachSessionCookie, OAUTH_STATE_COOKIE_NAME } from "@/lib/session";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const appUrl = getAppUrl(url.origin);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  const clearState = (res: NextResponse) => {
    res.cookies.set({
      name: OAUTH_STATE_COOKIE_NAME,
      value: "",
      httpOnly: true,
      secure: isCookieSecure(appUrl),
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return res;
  };

  if (error) {
    return clearState(NextResponse.redirect(new URL(`/?auth_error=${encodeURIComponent(error)}`, appUrl)));
  }

  const cookieStore = await cookies();
  const expectedState = cookieStore.get(OAUTH_STATE_COOKIE_NAME)?.value;

  if (!code || !state || !expectedState || state !== expectedState) {
    return clearState(NextResponse.redirect(new URL("/?auth_error=invalid_state", appUrl)));
  }

  try {
    const { clientId, clientSecret } = getGoogleConfig();
    const redirectUri = `${appUrl}/api/auth/callback`;

    const body = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      cache: "no-store",
    });

    if (!tokenRes.ok) {
      return clearState(NextResponse.redirect(new URL("/?auth_error=token_exchange_failed", appUrl)));
    }

    const tokenData = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };

    if (!tokenData.access_token || !tokenData.refresh_token) {
      return clearState(NextResponse.redirect(new URL("/?auth_error=missing_refresh_token", appUrl)));
    }

    const response = clearState(NextResponse.redirect(new URL("/", appUrl)));
    await attachSessionCookie(
      response,
      {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        expiresAt: Math.floor(Date.now() / 1000) + (tokenData.expires_in || 3600),
      },
      appUrl
    );
    return response;
  } catch {
    return clearState(NextResponse.redirect(new URL("/?auth_error=callback_error", appUrl)));
  }
}
