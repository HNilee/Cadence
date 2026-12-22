import { AuthRevokedError, GoogleApiError } from "./google-calendar";
import type {
  CreateMoneyTransactionInput,
  MoneyLedgerResponse,
  MoneyTransaction,
  MoneyTransactionSource,
  MoneyTransactionType,
  UpdateMoneyTransactionInput,
} from "./types";

const DRIVE_FILES_API = "https://www.googleapis.com/drive/v3/files";
const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const SHEET_TAB_NAME = "Transactions";
const LEDGER_APP_PROP_KEY = "cadence_app";
const LEDGER_APP_PROP_VALUE = "money_ledger";
const LEDGER_TITLE = "Cadence Money Ledger";
const HEADER_ROW = [
  "id",
  "date",
  "type",
  "amount",
  "category",
  "note",
  "createdAt",
  "source",
  "externalId",
];

export class MissingDriveScopeError extends Error {
  constructor(
    message = "Google Sheets access requires the drive.file permission. Please reconnect Google."
  ) {
    super(message);
    this.name = "MissingDriveScopeError";
  }
}

// Per-instance cache mapping a short key derived from refreshToken -> spreadsheetId
const ledgerIdCache = new Map<string, { id: string; sheetTabId?: number }>();

async function hashKey(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf).slice(0, 12))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function googleJsonFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });

  if (res.status === 401) {
    throw new AuthRevokedError("Google access token rejected.");
  }

  if (!res.ok) {
    let message = `Google API error (${res.status})`;
    let reason = "";
    try {
      const data = (await res.json()) as {
        error?: { message?: string; status?: string; errors?: Array<{ reason?: string }> };
      };
      if (data.error?.message) message = data.error.message;
      reason = data.error?.errors?.[0]?.reason || data.error?.status || "";
    } catch {
      // Ignore parse error
    }

    if (
      res.status === 403 &&
      (reason === "insufficientPermissions" ||
        reason === "ACCESS_TOKEN_SCOPE_INSUFFICIENT" ||
        message.toLowerCase().includes("insufficient authentication scopes") ||
        message.toLowerCase().includes("insufficient permission"))
    ) {
      throw new MissingDriveScopeError();
    }

    if (res.status === 403 && message.toLowerCase().includes("has not been used in project")) {
      throw new GoogleApiError(403, message);
    }

    throw new GoogleApiError(res.status, message);
  }

  if (res.status === 204) {
    return null as T;
  }

  return (await res.json()) as T;
}

async function findExistingLedger(accessToken: string): Promise<string | null> {
  const q = `appProperties has { key='${LEDGER_APP_PROP_KEY}' and value='${LEDGER_APP_PROP_VALUE}' } and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`;
  const params = new URLSearchParams({
    q,
    fields: "files(id,name)",
    pageSize: "5",
    orderBy: "createdTime asc",
  });

  const data = await googleJsonFetch<{ files?: Array<{ id: string; name: string }> }>(
    `${DRIVE_FILES_API}?${params.toString()}`,
    accessToken
  );

  return data.files?.[0]?.id || null;
}

async function createLedgerSpreadsheet(
  accessToken: string
): Promise<{ id: string; sheetTabId: number }> {
  const created = await googleJsonFetch<{
    spreadsheetId: string;
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(SHEETS_API, accessToken, {
    method: "POST",
    body: JSON.stringify({
      properties: {
        title: LEDGER_TITLE,
      },
      sheets: [
        {
          properties: {
            title: SHEET_TAB_NAME,
            gridProperties: {
              frozenRowCount: 1,
            },
          },
        },
      ],
    }),
  });

  const spreadsheetId = created.spreadsheetId;
  const sheetTabId = created.sheets?.[0]?.properties?.sheetId ?? 0;

  // Tag file with appProperties so Cadence always finds the same ledger even if renamed or moved
  await googleJsonFetch(`${DRIVE_FILES_API}/${encodeURIComponent(spreadsheetId)}`, accessToken, {
    method: "PATCH",
    body: JSON.stringify({
      appProperties: {
        [LEDGER_APP_PROP_KEY]: LEDGER_APP_PROP_VALUE,
      },
    }),
  });

  // Write header row
  await googleJsonFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      `${SHEET_TAB_NAME}!A1:I1`
    )}?valueInputOption=RAW`,
    accessToken,
    {
      method: "PUT",
      body: JSON.stringify({
        values: [HEADER_ROW],
      }),
    }
  );

  return { id: spreadsheetId, sheetTabId };
}

async function resolveSheetTabId(accessToken: string, spreadsheetId: string): Promise<number> {
  const meta = await googleJsonFetch<{
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(
    `${SHEETS_API}/${encodeURIComponent(
      spreadsheetId
    )}?fields=sheets.properties(sheetId,title)`,
    accessToken
  );

  const match = meta.sheets?.find((s) => s.properties?.title === SHEET_TAB_NAME);
  return match?.properties?.sheetId ?? meta.sheets?.[0]?.properties?.sheetId ?? 0;
}

export async function ensureMoneyLedger(
  accessToken: string,
  refreshToken: string
): Promise<{ spreadsheetId: string; sheetTabId?: number }> {
  const cacheKey = await hashKey(refreshToken);
  const cached = ledgerIdCache.get(cacheKey);
  if (cached) {
    return { spreadsheetId: cached.id, sheetTabId: cached.sheetTabId };
  }

  const existingId = await findExistingLedger(accessToken);
  if (existingId) {
    ledgerIdCache.set(cacheKey, { id: existingId });
    return { spreadsheetId: existingId };
  }

  const created = await createLedgerSpreadsheet(accessToken);
  ledgerIdCache.set(cacheKey, created);
  return { spreadsheetId: created.id, sheetTabId: created.sheetTabId };
}

function parseRow(row: string[]): MoneyTransaction | null {
  const [id, date, rawType, rawAmount, category, note, createdAt, rawSource, externalId] = row;
  if (!id || !date) return null;
  const type: MoneyTransactionType = rawType === "income" ? "income" : "expense";
  const amount = Number(rawAmount);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const source: MoneyTransactionSource =
    rawSource === "gmail" ? "gmail" : rawSource === "ai" ? "ai" : "manual";
  return {
    id,
    date,
    type,
    amount,
    category: category || "Lainnya",
    note: note || "",
    createdAt: createdAt || `${date}T00:00:00.000Z`,
    source,
    externalId: externalId || "",
  };
}

function toRow(tx: MoneyTransaction): (string | number)[] {
  return [
    tx.id,
    tx.date,
    tx.type,
    tx.amount,
    tx.category,
    tx.note,
    tx.createdAt,
    tx.source || "manual",
    tx.externalId || "",
  ];
}

export async function listMoneyTransactions(
  accessToken: string,
  refreshToken: string
): Promise<MoneyLedgerResponse> {
  const { spreadsheetId } = await ensureMoneyLedger(accessToken, refreshToken);
  const range = encodeURIComponent(`${SHEET_TAB_NAME}!A2:I`);

  let values: string[][] = [];
  try {
    const res = await googleJsonFetch<{ values?: string[][] }>(
      `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`,
      accessToken
    );
    values = res.values || [];
  } catch (err) {
    // If the cached spreadsheet was trashed or removed externally, clear cache and rediscover once
    if (err instanceof GoogleApiError && err.status === 404) {
      const cacheKey = await hashKey(refreshToken);
      ledgerIdCache.delete(cacheKey);
      const refreshed = await ensureMoneyLedger(accessToken, refreshToken);
      const res = await googleJsonFetch<{ values?: string[][] }>(
        `${SHEETS_API}/${encodeURIComponent(refreshed.spreadsheetId)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`,
        accessToken
      );
      return {
        spreadsheetId: refreshed.spreadsheetId,
        spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${refreshed.spreadsheetId}`,
        transactions: (res.values || [])
          .map((row) => parseRow(row.map((cell) => String(cell ?? ""))))
          .filter((tx): tx is MoneyTransaction => tx !== null)
          .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
      };
    }
    throw err;
  }

  const transactions = values
    .map((row) => parseRow(row.map((cell) => String(cell ?? ""))))
    .filter((tx): tx is MoneyTransaction => tx !== null)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  return {
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
    transactions,
  };
}

export async function createMoneyTransaction(
  accessToken: string,
  refreshToken: string,
  input: CreateMoneyTransactionInput
): Promise<MoneyTransaction> {
  const { spreadsheetId } = await ensureMoneyLedger(accessToken, refreshToken);

  const tx: MoneyTransaction = {
    id: crypto.randomUUID(),
    date: input.date,
    type: input.type,
    amount: Math.round(input.amount),
    category: input.category.trim() || "Lainnya",
    note: (input.note || "").trim(),
    createdAt: new Date().toISOString(),
    source: input.source || "manual",
    externalId: input.externalId || "",
  };

  const range = encodeURIComponent(`${SHEET_TAB_NAME}!A:I`);
  await googleJsonFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        values: [toRow(tx)],
      }),
    }
  );

  return tx;
}

async function findRowIndexById(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<{ rowNumber: number; existing: MoneyTransaction | null }> {
  const range = encodeURIComponent(`${SHEET_TAB_NAME}!A2:I`);
  const res = await googleJsonFetch<{ values?: string[][] }>(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`,
    accessToken
  );

  const rows = res.values || [];
  const idx = rows.findIndex((r) => String(r[0] ?? "") === id);
  if (idx === -1) {
    throw new GoogleApiError(404, "Transaction not found.");
  }

  return {
    rowNumber: idx + 2, // 1-based sheet row, skipping header row
    existing: parseRow(rows[idx].map((cell) => String(cell ?? ""))),
  };
}

export async function updateMoneyTransaction(
  accessToken: string,
  refreshToken: string,
  input: UpdateMoneyTransactionInput
): Promise<MoneyTransaction> {
  const { spreadsheetId } = await ensureMoneyLedger(accessToken, refreshToken);
  const { rowNumber, existing } = await findRowIndexById(accessToken, spreadsheetId, input.id);
  if (!existing) {
    throw new GoogleApiError(404, "Transaction row is invalid.");
  }

  const updated: MoneyTransaction = {
    id: existing.id,
    date: input.date ?? existing.date,
    type: input.type ?? existing.type,
    amount: input.amount !== undefined ? Math.round(input.amount) : existing.amount,
    category: input.category !== undefined ? input.category.trim() || "Lainnya" : existing.category,
    note: input.note !== undefined ? input.note.trim() : existing.note,
    createdAt: existing.createdAt,
    source: existing.source || "manual",
    externalId: existing.externalId || "",
  };

  const range = encodeURIComponent(`${SHEET_TAB_NAME}!A${rowNumber}:I${rowNumber}`);
  await googleJsonFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${range}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: "PUT",
      body: JSON.stringify({
        values: [toRow(updated)],
      }),
    }
  );

  return updated;
}

export async function deleteMoneyTransaction(
  accessToken: string,
  refreshToken: string,
  id: string
): Promise<void> {
  const cacheKey = await hashKey(refreshToken);
  const ledger = await ensureMoneyLedger(accessToken, refreshToken);
  const { rowNumber } = await findRowIndexById(accessToken, ledger.spreadsheetId, id);

  let sheetTabId = ledger.sheetTabId;
  if (sheetTabId === undefined) {
    sheetTabId = await resolveSheetTabId(accessToken, ledger.spreadsheetId);
    ledgerIdCache.set(cacheKey, { id: ledger.spreadsheetId, sheetTabId });
  }

  await googleJsonFetch(
    `${SHEETS_API}/${encodeURIComponent(ledger.spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId: sheetTabId,
                dimension: "ROWS",
                startIndex: rowNumber - 1, // 0-based inclusive
                endIndex: rowNumber, // 0-based exclusive
              },
            },
          },
        ],
      }),
    }
  );
}
