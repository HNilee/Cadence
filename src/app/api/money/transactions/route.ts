import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withGoogleSession } from "@/lib/api-guard";
import {
  createMoneyTransaction,
  listMoneyTransactions,
  MissingDriveScopeError,
} from "@/lib/money-sheets";
import { safeLogHistory } from "@/lib/history-sheets";

const createTxSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  type: z.enum(["income", "expense"]),
  amount: z.number().finite().positive().max(100_000_000_000),
  category: z.string().trim().min(1).max(60),
  note: z.string().max(400).optional(),
});

export async function GET(request: NextRequest) {
  return withGoogleSession(request, async (session) => {
    try {
      const ledger = await listMoneyTransactions(session.accessToken, session.refreshToken);
      return NextResponse.json(ledger);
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

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createTxSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Invalid input." },
      { status: 400 }
    );
  }

  return withGoogleSession(request, async (session) => {
    try {
      const transaction = await createMoneyTransaction(
        session.accessToken,
        session.refreshToken,
        parsed.data
      );
      await safeLogHistory(session.accessToken, session.refreshToken, {
        domain: "money",
        action: "ADD",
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
      return NextResponse.json({ transaction }, { status: 201 });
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
