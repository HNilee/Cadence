import { EncryptJWT, jwtDecrypt } from "jose";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSessionSecret, isCookieSecure } from "./env";

export const SESSION_COOKIE_NAME = "cadence_session";
export const OAUTH_STATE_COOKIE_NAME = "cadence_oauth_state";
const REFRESH_BUFFER_SECONDS = 120;

export interface SessionPayload {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // Unix timestamp in seconds
}

interface RawSessionClaims {
  at: string;
  rt: string;
  exp_at: number;
}

async function deriveKey(): Promise<Uint8Array> {
  const secret = getSessionSecret();
  const encoded = new TextEncoder().encode(secret);
  const hash = await crypto.subtle.digest("SHA-256", encoded);
  return new Uint8Array(hash);
}

export async function sealSession(payload: SessionPayload): Promise<string> {
  const key = await deriveKey();
  const claims: RawSessionClaims = {
    at: payload.accessToken,
    rt: payload.refreshToken,
    exp_at: payload.expiresAt,
  };

  // Cookie lives up to 30 days; actual validity is governed by Google refresh_token.
  return new EncryptJWT(claims as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .encrypt(key);
}

export async function unsealSession(token: string): Promise<SessionPayload | null> {
  try {
    const key = await deriveKey();
    const { payload } = await jwtDecrypt(token, key, {
      clockTolerance: 30,
    });

    const at = payload.at;
    const rt = payload.rt;
    const expAt = payload.exp_at;

    if (typeof at !== "string" || typeof rt !== "string" || typeof expAt !== "number") {
      return null;
    }

    return {
      accessToken: at,
      refreshToken: rt,
      expiresAt: expAt,
    };
  } catch {
    return null;
  }
}

export async function getSessionFromCookies(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;
  return unsealSession(raw);
}

export async function attachSessionCookie(
  response: NextResponse,
  payload: SessionPayload,
  requestUrl?: string
): Promise<NextResponse> {
  const sealed = await sealSession(payload);
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: sealed,
    httpOnly: true,
    secure: isCookieSecure(requestUrl),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
}

export function clearSessionCookie(response: NextResponse, requestUrl?: string): NextResponse {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: isCookieSecure(requestUrl),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

export function needsRefresh(session: SessionPayload): boolean {
  const nowSeconds = Math.floor(Date.now() / 1000);
  return session.expiresAt - nowSeconds <= REFRESH_BUFFER_SECONDS;
}
