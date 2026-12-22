import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withGoogleSession } from "@/lib/api-guard";
import {
  deleteMoneyTransaction,
  MissingDriveScopeError,
  updateMoneyTransaction,
} from "@/lib/money-sheets";
import { safeLogHistory } from "@/lib/history-sheets";

const patchTxSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  type: z.enum(["income", "expense"]).optional(),
  amount: z.number().finite().positive().max(100_000_000_000).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  note: z.string().max(400).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ txId: string }> }
) {
  const { txId } = await context.params;
  if (!txId) {
    return NextResponse.json({ error: "INVALID_ID", message: "txId is required." }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = patchTxSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Invalid input." },
      { status: 400 }
    );
  }

  return withGoogleSession(request, async (session) => {
    try {
      const transaction = await updateMoneyTransaction(
        session.accessToken,
        session.refreshToken,
        { id: decodeURIComponent(txId), ...parsed.data }
      );
      await safeLogHistory(session.accessToken, session.refreshToken, {
        domain: "money",
        action: "UPDATE",
        source: "manual",
        summary: transaction.note
          ? `${transaction.category}: ${transaction.note}`
          : transaction.category,
        category: transaction.category,
        targetId: transaction.id,
        details: `${transaction.type === "income" ? "+" : "-"}Rp ${new Intl.NumberFormat(
          "id-ID"
        ).format(transaction.amount)} (${transaction.date})`,
      });
      return NextResponse.json({ transaction });
    } catch (error) {
      if (error instanceof MissingDriveScopeError) {
        return NextResponse.json(
          { error: "MISSING_DRIVE_SCOPE", message: error.message },
          { status: 403 }
        );
      }
      throw error;
    }
  });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ txId: string }> }
) {
  const { txId } = await context.params;
  if (!txId) {
    return NextResponse.json({ error: "INVALID_ID", message: "txId is required." }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const summaryParam = searchParams.get("summary") || "";
  const categoryParam = searchParams.get("category") || "Lainnya";
  const detailsParam = searchParams.get("details") || "";

  return withGoogleSession(request, async (session) => {
    try {
      await deleteMoneyTransaction(
        session.accessToken,
        session.refreshToken,
        decodeURIComponent(txId)
      );
      await safeLogHistory(session.accessToken, session.refreshToken, {
        domain: "money",
        action: "DELETE",
        source: "manual",
        summary: summaryParam || decodeURIComponent(txId),
        category: categoryParam,
        targetId: decodeURIComponent(txId),
        details: detailsParam || "Deleted transaction",
      });
      return NextResponse.json({ ok: true, id: txId });
    } catch (error) {
      if (error instanceof MissingDriveScopeError) {
        return NextResponse.json(
          { error: "MISSING_DRIVE_SCOPE", message: error.message },
          { status: 403 }
        );
      }
      throw error;
    }
  });
}
