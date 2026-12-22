import { HistoryApp } from "@/components/history-app";
import { isGoogleAuthConfigured, isN8nConfigured } from "@/lib/env";
import { getSessionFromCookies } from "@/lib/session";
import type { SessionStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const configured = isGoogleAuthConfigured();
  const agentConfigured = isN8nConfigured();

  let initialSession: SessionStatus = {
    authenticated: false,
    reason: configured ? "missing" : "unconfigured",
    agentConfigured,
  };

  if (configured) {
    const cookieSession = await getSessionFromCookies();
    if (cookieSession) {
      initialSession = {
        authenticated: true,
        expiresAt: cookieSession.expiresAt,
        agentConfigured,
      };
    }
  }

  return <HistoryApp initialSession={initialSession} />;
}
