import { GoogleApiError } from "./google-calendar";
import { ensureMoneyLedger, MissingDriveScopeError } from "./money-sheets";
import type {
  HistoryAction,
  HistoryDomain,
  HistoryEntry,
  HistoryResponse,
  HistorySource,
} from "./types";

const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const HISTORY_TAB_NAME = "History";
const HISTORY_HEADER_ROW = [
  "id",
  "timestamp",
  "domain",
  "action",
  "source",
  "summary",
  "category",
  "targetId",
  "details",
];

// Cache which spreadsheets are known to already have the History tab initialized
const initializedHistoryTabs = new Set<string>();

async function sheetsFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });

  if (!res.ok) {
    let message = `Google Sheets API error (${res.status})`;
    try {
      const data = (await res.json()) as {
        error?: { message?: string; status?: string; errors?: Array<{ reason?: string }> };
      };
      if (data.error?.message) message = data.error.message;
      const reason = data.error?.errors?.[0]?.reason || data.error?.status || "";
      if (
        res.status === 403 &&
        (reason === "insufficientPermissions" ||
          reason === "ACCESS_TOKEN_SCOPE_INSUFFICIENT" ||
          message.toLowerCase().includes("insufficient authentication scopes") ||
          message.toLowerCase().includes("insufficient permission"))
      ) {
        throw new MissingDriveScopeError();
      }
    } catch (err) {
      if (err instanceof MissingDriveScopeError) throw err;
    }
    throw new GoogleApiError(res.status, message);
  }

  if (res.status === 204) return null as T;
  return (await res.json()) as T;
}

async function ensureHistoryTab(accessToken: string, spreadsheetId: string): Promise<void> {
  if (initializedHistoryTabs.has(spreadsheetId)) return;

  const meta = await sheetsFetch<{
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    accessToken
  );

  const exists = meta.sheets?.some((s) => s.properties?.title === HISTORY_TAB_NAME);
  if (!exists) {
    await sheetsFetch(`${SHEETS_API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
      method: "POST",
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: HISTORY_TAB_NAME,
                gridProperties: { frozenRowCount: 1 },
              },
            },
          },
        ],
      }),
    });

    await sheetsFetch(
      `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        `${HISTORY_TAB_NAME}!A1:I1`
      )}?valueInputOption=RAW`,
      accessToken,
      {
        method: "PUT",
        body: JSON.stringify({ values: [HISTORY_HEADER_ROW] }),
      }
    );
  }

  initializedHistoryTabs.add(spreadsheetId);
}

function parseHistoryRow(row: string[]): HistoryEntry | null {
  const [id, timestamp, domain, action, source, summary, category, targetId, details] = row;
  if (!id || !timestamp) return null;
  const safeDomain: HistoryDomain = domain === "money" ? "money" : "calendar";
  const safeAction: HistoryAction =
    action === "UPDATE" ? "UPDATE" : action === "DELETE" ? "DELETE" : "ADD";
  const safeSource: HistorySource =
    source === "ai" ? "ai" : source === "gmail" ? "gmail" : "manual";

  return {
    id,
    timestamp,
    domain: safeDomain,
    action: safeAction,
    source: safeSource,
    summary: summary || "(Untitled)",
    category: category || (safeDomain === "money" ? "Lainnya" : "Event"),
    targetId: targetId || "",
    details: details || "",
  };
}

export interface LogHistoryInput {
  domain: HistoryDomain;
  action: HistoryAction;
  source: HistorySource;
  summary: string;
  category: string;
  targetId?: string;
  details?: string;
}

export async function appendHistoryEntry(
  accessToken: string,
  refreshToken: string,
  input: LogHistoryInput
): Promise<HistoryEntry> {
  const { spreadsheetId } = await ensureMoneyLedger(accessToken, refreshToken);
  await ensureHistoryTab(accessToken, spreadsheetId);

  const entry: HistoryEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    domain: input.domain,
    action: input.action,
    source: input.source,
    summary: input.summary.trim() || "(Untitled)",
    category: input.category.trim() || (input.domain === "money" ? "Lainnya" : "Event"),
    targetId: input.targetId || "",
    details: (input.details || "").trim(),
  };

  await sheetsFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      `${HISTORY_TAB_NAME}!A:I`
    )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        values: [
          [
            entry.id,
            entry.timestamp,
            entry.domain,
            entry.action,
            entry.source,
            entry.summary,
            entry.category,
            entry.targetId,
            entry.details,
          ],
        ],
      }),
    }
  );

  return entry;
}

/**
 * Best-effort audit logger: never fails a primary Calendar/Money mutation
 * if Drive/Sheets access is unavailable or not yet granted.
 */
export async function safeLogHistory(
  accessToken: string,
  refreshToken: string,
  input: LogHistoryInput
): Promise<void> {
  try {
    await appendHistoryEntry(accessToken, refreshToken, input);
  } catch (err) {
    console.warn(
      "[cadence] History log skipped:",
      err instanceof Error ? err.message : "unknown"
    );
  }
}

export async function listHistoryEntries(
  accessToken: string,
  refreshToken: string
): Promise<HistoryResponse> {
  const { spreadsheetId } = await ensureMoneyLedger(accessToken, refreshToken);
  await ensureHistoryTab(accessToken, spreadsheetId);

  const res = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      `${HISTORY_TAB_NAME}!A2:I`
    )}?valueRenderOption=UNFORMATTED_VALUE`,
    accessToken
  );

  const entries = (res.values || [])
    .map((row) => parseHistoryRow(row.map((cell) => String(cell ?? ""))))
    .filter((item): item is HistoryEntry => item !== null)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  return {
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
    entries,
  };
}
