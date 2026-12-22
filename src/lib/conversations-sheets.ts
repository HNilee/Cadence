import { GoogleApiError } from "./google-calendar";
import { ensureMoneyLedger, MissingDriveScopeError } from "./money-sheets";
import type {
  AgentProposedAction,
  ConversationMessage,
  ConversationRole,
  ConversationsListResponse,
  ConversationSummary,
  ConversationThreadResponse,
  HistoryDomain,
  MoneyAgentProposedAction,
} from "./types";

const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const CONV_TAB_NAME = "Conversations";
const CONV_HEADER_ROW = [
  "id",
  "conversationId",
  "title",
  "domain",
  "role",
  "content",
  "status",
  "actionsJson",
  "createdAt",
];

const initializedConvTabs = new Set<string>();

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

async function ensureConvTab(accessToken: string, spreadsheetId: string): Promise<number> {
  const meta = await sheetsFetch<{
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
    accessToken
  );

  const existing = meta.sheets?.find((s) => s.properties?.title === CONV_TAB_NAME);
  if (existing?.properties?.sheetId !== undefined) {
    initializedConvTabs.add(spreadsheetId);
    return existing.properties.sheetId;
  }

  const added = await sheetsFetch<{
    replies?: Array<{ addSheet?: { properties?: { sheetId?: number } } }>;
  }>(`${SHEETS_API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
    method: "POST",
    body: JSON.stringify({
      requests: [
        {
          addSheet: {
            properties: {
              title: CONV_TAB_NAME,
              gridProperties: { frozenRowCount: 1 },
            },
          },
        },
      ],
    }),
  });

  await sheetsFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      `${CONV_TAB_NAME}!A1:I1`
    )}?valueInputOption=RAW`,
    accessToken,
    {
      method: "PUT",
      body: JSON.stringify({ values: [CONV_HEADER_ROW] }),
    }
  );

  initializedConvTabs.add(spreadsheetId);
  return added.replies?.[0]?.addSheet?.properties?.sheetId ?? 0;
}

function makeTitleFromPrompt(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, " ").trim();
  if (cleaned.length <= 54) return cleaned || "New conversation";
  return `${cleaned.slice(0, 51).trimEnd()}...`;
}

function parseRow(row: string[]): ConversationMessage | null {
  const [id, conversationId, title, domain, role, content, status, actionsJson, createdAt] = row;
  if (!id || !conversationId || !createdAt) return null;
  const safeDomain: HistoryDomain = domain === "money" ? "money" : "calendar";
  const safeRole: ConversationRole = role === "assistant" ? "assistant" : "user";

  let actions: Array<AgentProposedAction | MoneyAgentProposedAction> | undefined;
  if (actionsJson) {
    try {
      const parsed = JSON.parse(actionsJson);
      if (Array.isArray(parsed)) actions = parsed;
    } catch {
      // Ignore malformed JSON
    }
  }

  return {
    id,
    conversationId,
    title: title || "Conversation",
    domain: safeDomain,
    role: safeRole,
    content: content || "",
    status: status || undefined,
    actions,
    createdAt,
  };
}

export async function appendConversationTurn(
  accessToken: string,
  refreshToken: string,
  input: {
    conversationId?: string;
    title?: string;
    domain: HistoryDomain;
    userPrompt: string;
    assistantMessage: string;
    status?: string;
    actions?: Array<AgentProposedAction | MoneyAgentProposedAction>;
  }
): Promise<string> {
  const { spreadsheetId } = await ensureMoneyLedger(accessToken, refreshToken);
  if (!initializedConvTabs.has(spreadsheetId)) {
    await ensureConvTab(accessToken, spreadsheetId);
  }

  const conversationId = input.conversationId || crypto.randomUUID();
  const title = input.title?.trim() || makeTitleFromPrompt(input.userPrompt);
  const now = new Date();
  const userTime = now.toISOString();
  const assistantTime = new Date(now.getTime() + 10).toISOString();

  const rows = [
    [
      crypto.randomUUID(),
      conversationId,
      title,
      input.domain,
      "user",
      input.userPrompt,
      "",
      "",
      userTime,
    ],
    [
      crypto.randomUUID(),
      conversationId,
      title,
      input.domain,
      "assistant",
      input.assistantMessage,
      input.status || "",
      input.actions && input.actions.length > 0 ? JSON.stringify(input.actions) : "",
      assistantTime,
    ],
  ];

  await sheetsFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      `${CONV_TAB_NAME}!A:I`
    )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({ values: rows }),
    }
  );

  return conversationId;
}

/**
 * Best-effort persistence: never breaks Quick Command Bar if Drive scope isn't granted yet.
 */
export async function safeAppendConversationTurn(
  accessToken: string,
  refreshToken: string,
  input: Parameters<typeof appendConversationTurn>[2]
): Promise<string | undefined> {
  try {
    return await appendConversationTurn(accessToken, refreshToken, input);
  } catch (err) {
    console.warn(
      "[cadence] Conversation save skipped:",
      err instanceof Error ? err.message : "unknown"
    );
    return undefined;
  }
}

async function fetchAllMessages(
  accessToken: string,
  refreshToken: string
): Promise<{ spreadsheetId: string; messages: ConversationMessage[] }> {
  const { spreadsheetId } = await ensureMoneyLedger(accessToken, refreshToken);
  if (!initializedConvTabs.has(spreadsheetId)) {
    await ensureConvTab(accessToken, spreadsheetId);
  }

  const res = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      `${CONV_TAB_NAME}!A2:I`
    )}?valueRenderOption=UNFORMATTED_VALUE`,
    accessToken
  );

  const messages = (res.values || [])
    .map((row) => parseRow(row.map((cell) => String(cell ?? ""))))
    .filter((m): m is ConversationMessage => m !== null);

  return { spreadsheetId, messages };
}

export async function listConversations(
  accessToken: string,
  refreshToken: string
): Promise<ConversationsListResponse> {
  const { spreadsheetId, messages } = await fetchAllMessages(accessToken, refreshToken);
  const grouped = new Map<string, ConversationMessage[]>();

  for (const msg of messages) {
    const list = grouped.get(msg.conversationId) || [];
    list.push(msg);
    grouped.set(msg.conversationId, list);
  }

  const conversations: ConversationSummary[] = [];
  for (const [conversationId, msgs] of grouped.entries()) {
    msgs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const first = msgs[0];
    const last = msgs[msgs.length - 1];
    conversations.push({
      conversationId,
      title: first.title,
      domain: first.domain,
      lastMessage: last.content,
      messageCount: msgs.length,
      updatedAt: last.createdAt,
    });
  }

  conversations.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return {
    conversations,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
  };
}

export async function getConversationThread(
  accessToken: string,
  refreshToken: string,
  conversationId: string
): Promise<ConversationThreadResponse | null> {
  const { messages } = await fetchAllMessages(accessToken, refreshToken);
  const thread = messages
    .filter((m) => m.conversationId === conversationId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  if (thread.length === 0) return null;

  return {
    conversationId,
    title: thread[0].title,
    domain: thread[0].domain,
    messages: thread,
  };
}

export async function deleteConversation(
  accessToken: string,
  refreshToken: string,
  conversationId: string
): Promise<void> {
  const { spreadsheetId } = await ensureMoneyLedger(accessToken, refreshToken);
  const sheetId = await ensureConvTab(accessToken, spreadsheetId);

  const res = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      `${CONV_TAB_NAME}!A2:B`
    )}?valueRenderOption=UNFORMATTED_VALUE`,
    accessToken
  );

  const rows = res.values || [];
  const rowIndicesToDelete: number[] = [];
  rows.forEach((row, idx) => {
    if (String(row[1] ?? "") === conversationId) {
      rowIndicesToDelete.push(idx + 1); // 0-based index in sheet (row 0 is header)
    }
  });

  if (rowIndicesToDelete.length === 0) return;

  // Delete from bottom to top so row indices stay valid
  const requests = rowIndicesToDelete
    .sort((a, b) => b - a)
    .map((rowIndex) => ({
      deleteDimension: {
        range: {
          sheetId,
          dimension: "ROWS",
          startIndex: rowIndex,
          endIndex: rowIndex + 1,
        },
      },
    }));

  await sheetsFetch(`${SHEETS_API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
    method: "POST",
    body: JSON.stringify({ requests }),
  });
}

/**
 * Formats recent messages from a conversation thread into a compact prompt prefix
 * so both existing n8n workflows inherit multi-turn context immediately.
 */
export function buildPromptWithContext(
  prompt: string,
  history?: Array<{ role: ConversationRole; content: string }>
): string {
  if (!history || history.length === 0) return prompt;
  const recent = history.slice(-10);
  const lines = recent.map(
    (m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`
  );
  return `Previous conversation context:\n${lines.join("\n")}\n\nCurrent user request: ${prompt}`;
}
