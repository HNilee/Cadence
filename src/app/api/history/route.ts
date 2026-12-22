import { NextRequest, NextResponse } from "next/server";
import { withGoogleSession } from "@/lib/api-guard";
import { listHistoryEntries } from "@/lib/history-sheets";
import { MissingDriveScopeError } from "@/lib/money-sheets";

export async function GET(request: NextRequest) {
  return withGoogleSession(request, async (session) => {
    try {
      const history = await listHistoryEntries(session.accessToken, session.refreshToken);
      return NextResponse.json(history);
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
