import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withGoogleSession } from "@/lib/api-guard";
import {
  deleteMoneyTransaction,
  MissingDriveScopeError,
  updateMoneyTransaction,
} from "@/lib/money-sheets";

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

  return withGoogleSession(request, async (session) => {
    try {
      await deleteMoneyTransaction(
        session.accessToken,
        session.refreshToken,
        decodeURIComponent(txId)
      );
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
