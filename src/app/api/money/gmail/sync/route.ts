import { NextRequest, NextResponse } from "next/server";
import { withGoogleSession } from "@/lib/api-guard";
import { MissingGmailScopeError, scanRecentGmailTransactions } from "@/lib/gmail-money";
import { safeLogHistory } from "@/lib/history-sheets";
import {
  createMoneyTransaction,
  listMoneyTransactions,
  MissingDriveScopeError,
} from "@/lib/money-sheets";
import type { MoneyTransaction } from "@/lib/types";

export async function POST(request: NextRequest) {
  return withGoogleSession(request, async (session) => {
    try {
      const ledger = await listMoneyTransactions(session.accessToken, session.refreshToken);
      const existingExternalIds = new Set(
        ledger.transactions
          .map((tx) => tx.externalId)
          .filter((id): id is string => Boolean(id))
      );

      const scan = await scanRecentGmailTransactions(
        session.accessToken,
        existingExternalIds,
        30
      );

      const imported: MoneyTransaction[] = [];
      for (const item of scan.detected) {
        const created = await createMoneyTransaction(session.accessToken, session.refreshToken, {
          date: item.date,
          type: item.type,
          amount: item.amount,
          category: item.category,
          note: item.note,
          source: "gmail",
          externalId: item.externalId,
        });
        imported.push(created);

        await safeLogHistory(session.accessToken, session.refreshToken, {
          domain: "money",
          action: "ADD",
          source: "gmail",
          summary: created.note ? `${created.category}: ${created.note}` : created.category,
          category: created.category,
          targetId: created.id,
          details: `${created.type === "income" ? "+" : "-"}Rp ${new Intl.NumberFormat(
            "id-ID"
          ).format(created.amount)} (${created.date})`,
        });
      }

      return NextResponse.json({
        ok: true,
        scannedCount: scan.scannedCount,
        skippedDuplicates: scan.skippedDuplicates,
        importedCount: imported.length,
        imported,
      });
    } catch (error) {
      if (error instanceof MissingGmailScopeError) {
        return NextResponse.json(
          { error: "MISSING_GMAIL_SCOPE", message: error.message },
          { status: 403 }
        );
      }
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
