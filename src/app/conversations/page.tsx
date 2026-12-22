import { ConversationsApp } from "@/components/conversations-app";
import { isGoogleAuthConfigured, isN8nConfigured } from "@/lib/env";
import { getSessionFromCookies } from "@/lib/session";
import type { SessionStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

interface ConversationsPageProps {
  searchParams: Promise<{ id?: string }>;
}

export default async function ConversationsPage({ searchParams }: ConversationsPageProps) {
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

  return (
    <ConversationsApp
      initialSession={initialSession}
      initialConversationId={params.id || null}
    />
  );
}
