import { NextRequest, NextResponse } from "next/server";
import { withGoogleSession } from "@/lib/api-guard";
import { deleteConversation, getConversationThread } from "@/lib/conversations-sheets";
import { MissingDriveScopeError } from "@/lib/money-sheets";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ conversationId: string }> }
) {
  const { conversationId } = await context.params;
  if (!conversationId) {
    return NextResponse.json(
      { error: "INVALID_ID", message: "conversationId is required." },
      { status: 400 }
    );
  }

  return withGoogleSession(request, async (session) => {
    try {
      const thread = await getConversationThread(
        session.accessToken,
        session.refreshToken,
        decodeURIComponent(conversationId)
      );
      if (!thread) {
        return NextResponse.json(
          { error: "NOT_FOUND", message: "Conversation not found." },
          { status: 404 }
        );
      }
      return NextResponse.json(thread);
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
  context: { params: Promise<{ conversationId: string }> }
) {
  const { conversationId } = await context.params;
  if (!conversationId) {
    return NextResponse.json(
      { error: "INVALID_ID", message: "conversationId is required." },
      { status: 400 }
    );
  }

  return withGoogleSession(request, async (session) => {
    try {
      await deleteConversation(
        session.accessToken,
        session.refreshToken,
        decodeURIComponent(conversationId)
      );
      return NextResponse.json({ ok: true, conversationId });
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
