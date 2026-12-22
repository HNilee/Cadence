import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withGoogleSession } from "@/lib/api-guard";
import {
  createMoneyTransaction,
  deleteMoneyTransaction,
  MissingDriveScopeError,
  updateMoneyTransaction,
} from "@/lib/money-sheets";
import { safeLogHistory } from "@/lib/history-sheets";

const moneyActionSchema = z.object({
  id: z.string(),
  type: z.enum(["CREATE", "UPDATE", "DELETE"]),
  txId: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  txType: z.enum(["income", "expense"]).optional(),
  amount: z.number().finite().positive().optional(),
  category: z.string().optional(),
  note: z.string().optional(),
  summary: z.string().min(1),
  reason: z.string().optional(),
});

const executeMoneySchema = z.object({
  actions: z.array(moneyActionSchema).min(1).max(25),
});

function formatRp(amount?: number, txType?: "income" | "expense"): string {
  if (!amount) return "";
  return `${txType === "income" ? "+" : "-"}Rp ${new Intl.NumberFormat("id-ID").format(
    Math.round(amount)
  )}`;
}

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = executeMoneySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Invalid actions." },
      { status: 400 }
    );
  }

  return withGoogleSession(request, async (session) => {
    const results: Array<{ id: string; ok: boolean; summary: string; error?: string }> = [];

    for (const action of parsed.data.actions) {
      try {
        if (action.type === "CREATE") {
          if (!action.date || !action.txType || !action.amount) {
            throw new Error("Missing date, type, or amount for CREATE action");
          }
          const created = await createMoneyTransaction(session.accessToken, session.refreshToken, {
            date: action.date,
            type: action.txType,
            amount: action.amount,
            category: action.category || "Lainnya",
            note: action.note || "",
          });
          await safeLogHistory(session.accessToken, session.refreshToken, {
            domain: "money",
            action: "ADD",
            source: "ai",
            summary: created.note ? `${created.category}: ${created.note}` : created.category,
            category: created.category,
            targetId: created.id,
            details: `${formatRp(created.amount, created.type)} (${created.date})`,
          });
          results.push({ id: action.id, ok: true, summary: action.summary });
        } else if (action.type === "UPDATE") {
          if (!action.txId) throw new Error("Missing txId for UPDATE action");
          const updated = await updateMoneyTransaction(session.accessToken, session.refreshToken, {
            id: action.txId,
            date: action.date,
            type: action.txType,
            amount: action.amount,
            category: action.category,
            note: action.note,
          });
          await safeLogHistory(session.accessToken, session.refreshToken, {
            domain: "money",
            action: "UPDATE",
            source: "ai",
            summary: updated.note ? `${updated.category}: ${updated.note}` : updated.category,
            category: updated.category,
            targetId: updated.id,
            details: `${formatRp(updated.amount, updated.type)} (${updated.date})`,
          });
          results.push({ id: action.id, ok: true, summary: action.summary });
        } else {
          if (!action.txId) throw new Error("Missing txId for DELETE action");
          await deleteMoneyTransaction(session.accessToken, session.refreshToken, action.txId);
          await safeLogHistory(session.accessToken, session.refreshToken, {
            domain: "money",
            action: "DELETE",
            source: "ai",
            summary: action.summary,
            category: action.category || "Lainnya",
            targetId: action.txId,
            details: action.reason || formatRp(action.amount, action.txType) || "Deleted by AI agent",
          });
          results.push({ id: action.id, ok: true, summary: action.summary });
        }
      } catch (err) {
        if (err instanceof MissingDriveScopeError) {
          return NextResponse.json(
            { error: "MISSING_DRIVE_SCOPE", message: err.message },
            { status: 403 }
          );
        }
        results.push({
          id: action.id,
          ok: false,
          summary: action.summary,
          error: err instanceof Error ? err.message : "Action failed",
        });
      }
    }

    const succeeded = results.filter((r) => r.ok).length;
    const failed = results.length - succeeded;

    return NextResponse.json(
      { ok: failed === 0, succeeded, failed, results },
      { status: failed > 0 && succeeded === 0 ? 500 : 200 }
    );
  });
}
