import { AuthRevokedError, GoogleApiError } from "./google-calendar";
import type { CreateMoneyTransactionInput, MoneyTransactionType } from "./types";

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me/messages";

export class MissingGmailScopeError extends Error {
  constructor(
    message = "Gmail access requires the gmail.readonly permission. Please reconnect Google."
  ) {
    super(message);
    this.name = "MissingGmailScopeError";
  }
}

interface GmailMessagePart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailMessagePart[];
}

interface GmailHeader {
  name: string;
  value: string;
}

interface GmailMessage {
  id: string;
  internalDate?: string;
  snippet?: string;
  payload?: {
    headers?: GmailHeader[];
    mimeType?: string;
    body?: { data?: string };
    parts?: GmailMessagePart[];
  };
}

export interface DetectedGmailTransaction extends CreateMoneyTransactionInput {
  externalId: string;
  subject: string;
  from: string;
}

async function gmailFetch<T>(url: string, accessToken: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (res.status === 401) {
    throw new AuthRevokedError("Google access token rejected.");
  }

  if (!res.ok) {
    let message = `Gmail API error (${res.status})`;
    let reason = "";
    try {
      const data = (await res.json()) as {
        error?: { message?: string; status?: string; errors?: Array<{ reason?: string }> };
      };
      if (data.error?.message) message = data.error.message;
      reason = data.error?.errors?.[0]?.reason || data.error?.status || "";
    } catch {
      // Ignore parse failure
    }

    if (
      res.status === 403 &&
      (reason === "insufficientPermissions" ||
        reason === "ACCESS_TOKEN_SCOPE_INSUFFICIENT" ||
        message.toLowerCase().includes("insufficient authentication scopes") ||
        message.toLowerCase().includes("insufficient permission"))
    ) {
      throw new MissingGmailScopeError();
    }

    throw new GoogleApiError(res.status, message);
  }

  return (await res.json()) as T;
}

function decodeBase64Url(input: string): string {
  try {
    const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
    return Buffer.from(normalized, "base64").toString("utf8");
  } catch {
    return "";
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function extractBodyText(payload?: GmailMessage["payload"]): string {
  if (!payload) return "";

  const plainParts: string[] = [];
  const htmlParts: string[] = [];

  const walk = (part: GmailMessagePart) => {
    if (part.mimeType === "text/plain" && part.body?.data) {
      plainParts.push(decodeBase64Url(part.body.data));
    } else if (part.mimeType === "text/html" && part.body?.data) {
      htmlParts.push(decodeBase64Url(part.body.data));
    }
    if (part.parts) {
      for (const child of part.parts) walk(child);
    }
  };

  walk(payload);

  if (plainParts.length > 0) return plainParts.join("\n").trim();
  if (htmlParts.length > 0) return stripHtml(htmlParts.join("\n"));
  if (payload.body?.data) return stripHtml(decodeBase64Url(payload.body.data));
  return "";
}

function parseNumericAmount(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) return null;

  let normalized = cleaned;
  const hasDot = cleaned.includes(".");
  const hasComma = cleaned.includes(",");

  if (hasDot && hasComma) {
    // Whichever appears last is the decimal separator (e.g. 1.250.000,00 vs 1,250,000.00)
    if (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")) {
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (hasComma) {
    const parts = cleaned.split(",");
    if (parts.length === 2 && parts[1].length <= 2) {
      normalized = `${parts[0]}.${parts[1]}`;
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (hasDot) {
    const parts = cleaned.split(".");
    if (parts.length === 2 && parts[1].length <= 2) {
      normalized = cleaned;
    } else {
      normalized = cleaned.replace(/\./g, "");
    }
  }

  const value = Math.round(Number(normalized));
  if (!Number.isFinite(value) || value < 500 || value > 100_000_000_000) {
    return null;
  }
  return value;
}

function extractAmount(text: string): number | null {
  // Prioritize explicit currency labels used by BCA, Mandiri, BRI, BNI, e-wallets
  const patterns = [
    /(?:Total\s+(?:Bayar|Transaksi|Pembayaran|Tagihan)|Nominal|Jumlah|Amount)\s*[:=-]?\s*(?:IDR|Rp\.?)\s*([\d.,]+)/i,
    /(?:IDR|Rp\.?)\s*([\d.,]+)/i,
  ];

  for (const regex of patterns) {
    const match = text.match(regex);
    if (match?.[1]) {
      const amount = parseNumericAmount(match[1]);
      if (amount !== null) return amount;
    }
  }
  return null;
}

function extractDate(internalDate?: string): string {
  const ms = internalDate ? Number(internalDate) : Date.now();
  const date = Number.isFinite(ms) ? new Date(ms) : new Date();
  // Format YYYY-MM-DD in Asia/Jakarta (WIB)
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const y = parts.find((p) => p.type === "year")?.value || String(date.getFullYear());
  const m = parts.find((p) => p.type === "month")?.value || String(date.getMonth() + 1).padStart(2, "0");
  const d = parts.find((p) => p.type === "day")?.value || String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isFinancialTransactionEmail(subject: string, from: string, body: string): boolean {
  const combined = `${subject} ${from} ${body}`.toLowerCase();

  // Exclude obvious OTP, security alerts, promos, and newsletter blasts
  const noiseKeywords = [
    "otp",
    "kode verifikasi",
    "verification code",
    "password",
    "kata sandi",
    "login alert",
    "peringatan login",
    "promo",
    "diskon",
    "voucher",
    "cashback hingga",
    "newsletter",
    "unsubscribe",
    "berhenti berlangganan",
  ];
  const hasTransactionSignal =
    /(transaksi berhasil|pembayaran berhasil|transfer berhasil|dana masuk|uang masuk|transfer masuk|debit|kredit|qris|m-transfer|klikbca|mybca|internet transaction journal|bukti transaksi|receipt|invoice|order confirmation|struk)/i.test(
      combined
    );

  if (!hasTransactionSignal) return false;

  // Reject pure OTP/security emails even if they come from a bank domain
  if (!/(idr|rp\.?\s*\d)/i.test(combined)) return false;
  if (noiseKeywords.some((kw) => subject.toLowerCase().includes(kw))) return false;

  return true;
}

function classifyType(subject: string, body: string): MoneyTransactionType {
  const text = `${subject}\n${body}`.toLowerCase();
  const incomePatterns = [
    /dana masuk/,
    /uang masuk/,
    /transfer masuk/,
    /pembayaran diterima/,
    /menerima transfer/,
    /kredit\s*[:\s]/,
    /\bcredit(?:ed)?\b/,
    /\breceived\b/,
    /\brefund\b/,
    /\bgaji\b/,
    /\bsalary\b/,
    /\btop\s*up berhasil.*masuk/,
  ];
  const expensePatterns = [
    /pembayaran/,
    /transfer ke/,
    /m-transfer/,
    /qris/,
    /debit/,
    /tarik tunai/,
    /belanja/,
    /tagihan/,
    /\bpaid\b/,
    /\bpurchase\b/,
    /transaksi keluar/,
  ];

  if (incomePatterns.some((p) => p.test(text))) return "income";
  if (expensePatterns.some((p) => p.test(text))) return "expense";
  return "expense";
}

function classifyCategory(type: MoneyTransactionType, text: string): string {
  const lower = text.toLowerCase();
  if (type === "income") {
    if (/(gaji|payroll|salary)/.test(lower)) return "Gaji";
    if (/(freelance|project|invoice|honor)/.test(lower)) return "Freelance";
    if (/(bonus|thr|cashback|reward)/.test(lower)) return "Bonus";
    if (/(dividen|invest|bunga|reksadana|saham|bibit|ajaib)/.test(lower)) return "Investasi";
    return "Lainnya";
  }

  if (/(gofood|grabfood|shopeefood|kopi|coffee|starbucks|resto|cafe|makan|warung|bakery|mcd|kfc|hokben|indomaret|alfamart|superindo)/.test(lower)) {
    return "Makan";
  }
  if (/(gojek|grab|bluebird|kai|mrt|krl|transjakarta|pertamina|shell|spbu|parkir|tol|etoll|tiket|traveloka|tiket\.com)/.test(lower)) {
    return "Transport";
  }
  if (/(pln|listrik|pdam|indihome|biznet|telkom|telkomsel|xl|indosat|axis|bpjs|pajak|cicilan|sewa|kos|tagihan|bill|subscription|netflix|spotify|google one|icloud|youtube)/.test(lower)) {
    return "Tagihan";
  }
  if (/(tokopedia|shopee|lazada|blibli|zalora|uniqlo|h&m|ikea|marketplace|belanja)/.test(lower)) {
    return "Belanja";
  }
  if (/(apotek|kimia farma|guardian|century|halodoc|rumah sakit|klinik|dokter)/.test(lower)) {
    return "Kesehatan";
  }
  if (/(bioskop|cgv|xxi|cinema|steam|playstation|game|konser)/.test(lower)) {
    return "Hiburan";
  }
  return "Lainnya";
}

function extractNote(subject: string, from: string, body: string): string {
  // Try BCA merchant / recipient lines first
  const patterns = [
    /(?:Merchant|Nama Penerima|Penerima|Kepada|Tujuan|Keterangan|Berita)\s*[:=-]\s*([^\n\r]{2,80})/i,
  ];
  for (const regex of patterns) {
    const match = body.match(regex);
    if (match?.[1]?.trim()) {
      return match[1].trim().replace(/\s+/g, " ");
    }
  }

  const cleanFrom = from.replace(/<[^>]+>/g, "").replace(/"/g, "").trim();
  const cleanSubject = subject.trim().slice(0, 80);
  if (cleanSubject) return cleanSubject;
  return cleanFrom ? `Gmail: ${cleanFrom}` : "Gmail transaction";
}

export function parseGmailTransactionMessage(msg: GmailMessage): DetectedGmailTransaction | null {
  const headers = msg.payload?.headers || [];
  const getHeader = (name: string) =>
    headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || "";

  const subject = getHeader("Subject");
  const from = getHeader("From");
  const body = extractBodyText(msg.payload) || msg.snippet || "";

  if (!isFinancialTransactionEmail(subject, from, body)) {
    return null;
  }

  const amount = extractAmount(`${subject}\n${body}`);
  if (amount === null) return null;

  const type = classifyType(subject, body);
  const combined = `${subject} ${from} ${body}`;
  const category = classifyCategory(type, combined);
  const date = extractDate(msg.internalDate);
  const note = extractNote(subject, from, body);

  return {
    externalId: msg.id,
    subject,
    from,
    date,
    type,
    amount,
    category,
    note,
    source: "gmail",
  };
}

export async function scanRecentGmailTransactions(
  accessToken: string,
  existingExternalIds: Set<string>,
  daysBack = 30
): Promise<{
  scannedCount: number;
  skippedDuplicates: number;
  detected: DetectedGmailTransaction[];
}> {
  const query = encodeURIComponent(
    `(BCA OR myBCA OR KlikBCA OR QRIS OR Mandiri OR BRI OR BNI OR Jago OR SeaBank OR GoPay OR OVO OR DANA OR ShopeePay OR "transaksi berhasil" OR "pembayaran berhasil" OR "dana masuk" OR "uang masuk") newer_than:${daysBack}d`
  );

  const listRes = await gmailFetch<{ messages?: Array<{ id: string }> }>(
    `${GMAIL_API}?q=${query}&maxResults=40`,
    accessToken
  );

  const messageRefs = listRes.messages || [];
  let skippedDuplicates = 0;
  const detected: DetectedGmailTransaction[] = [];

  for (const ref of messageRefs) {
    if (existingExternalIds.has(ref.id)) {
      skippedDuplicates += 1;
      continue;
    }
    const msg = await gmailFetch<GmailMessage>(
      `${GMAIL_API}/${encodeURIComponent(ref.id)}?format=full`,
      accessToken
    );
    const parsed = parseGmailTransactionMessage(msg);
    if (parsed) {
      detected.push(parsed);
    }
  }

  return {
    scannedCount: messageRefs.length,
    skippedDuplicates,
    detected,
  };
}
