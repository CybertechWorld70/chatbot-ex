import { auth } from "@clerk/nextjs/server";
import { resolveAccountConversation } from "@/lib/account-conversations";
import { getDatabasePool } from "@/lib/db";
import { getConversationOwnerId } from "@/lib/conversation-owner";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { userId } = await auth();
  if (!userId) {
    return Response.json(
      { error: "Sign in to view saved chat history." },
      { status: 401 },
    );
  }

  try {
    const pool = getDatabasePool();
    const client = await pool.connect();
    let conversationId: string | null;
    try {
      await client.query("BEGIN");
      conversationId = await resolveAccountConversation(
        client,
        userId,
        getConversationOwnerId(request),
        false,
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    if (!conversationId) {
      return Response.json({ messages: [] });
    }

    const messages = await pool.query<{
      id: string;
      role: "user" | "assistant";
      content: string;
      created_at: Date;
    }>(
      `SELECT id, role, content, created_at
       FROM messages
       WHERE conversation_id = $1
       ORDER BY created_at, id`,
      [conversationId],
    );

    return Response.json({
      messages: messages.rows.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        createdAt: message.created_at.toISOString(),
      })),
    });
  } catch (error) {
    console.error(
      "Could not load the saved conversation:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "Saved chat history is temporarily unavailable." },
      { status: 503 },
    );
  }
}
