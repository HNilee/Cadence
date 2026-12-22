import { CadenceApp } from "@/components/cadence-app";
import { isGoogleAuthConfigured, isN8nConfigured } from "@/lib/env";
import { getSessionFromCookies } from "@/lib/session";
import type { SessionStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

interface HomePageProps {
  searchParams: Promise<{ auth_error?: string }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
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

  return <CadenceApp initialSession={initialSession} authError={params.auth_error || null} />;
}
