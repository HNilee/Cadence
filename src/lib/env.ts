const REQUIRED_GOOGLE_ENV = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SESSION_SECRET"] as const;

export function getAppUrl(fallbackOrigin?: string): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  if (fallbackOrigin) {
    return fallbackOrigin.replace(/\/+$/, "");
  }
  return "http://localhost:3000";
}

export function isCookieSecure(requestUrl?: string): boolean {
  const flag = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (flag === "true") return true;
  if (flag === "false") return false;

  const target = process.env.APP_URL?.trim() || requestUrl || "";
  return target.startsWith("https://");
}

export function isGoogleAuthConfigured(): boolean {
  return REQUIRED_GOOGLE_ENV.every((key) => Boolean(process.env[key]?.trim()));
}

export function isN8nConfigured(): boolean {
  return Boolean(process.env.N8N_WEBHOOK_URL?.trim() && process.env.N8N_WEBHOOK_SECRET?.trim());
}

export function getGoogleConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error("MISSING_GOOGLE_CONFIG");
  }
  return { clientId, clientSecret };
}

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error("MISSING_SESSION_SECRET");
  }
  return secret;
}

export function getN8nConfig() {
  const webhookUrl = process.env.N8N_WEBHOOK_URL?.trim();
  const webhookSecret = process.env.N8N_WEBHOOK_SECRET?.trim();
  if (!webhookUrl || !webhookSecret) {
    throw new Error("MISSING_N8N_CONFIG");
  }
  return { webhookUrl, webhookSecret };
}

export function getN8nMoneyConfig() {
  const webhookUrl =
    process.env.N8N_MONEY_WEBHOOK_URL?.trim() || process.env.N8N_WEBHOOK_URL?.trim();
  const webhookSecret = process.env.N8N_WEBHOOK_SECRET?.trim();
  if (!webhookUrl || !webhookSecret) {
    throw new Error("MISSING_N8N_CONFIG");
  }
  return {
    webhookUrl,
    webhookSecret,
    isDedicated: Boolean(process.env.N8N_MONEY_WEBHOOK_URL?.trim()),
  };
}
