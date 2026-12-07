import { randomUUID } from "node:crypto";
import { auth } from "@clerk/nextjs/server";
import { getDatabasePool } from "@/lib/db";
import { isSupportAgent, isTicketStatus } from "@/lib/tickets";
import {
  dispatchTicketEmailNotificationsBestEffort,
  enqueueTicketEmailNotification,
} from "@/lib/ticket-email-notifications";

export const runtime = "nodejs";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function authorizeAgent() {
  const { userId } = await auth();
  if (!userId) {
    return {
      userId: null,
      response: Response.json(
        { error: "Sign in to manage support tickets." },
        { status: 401 },
      ),
    };
  }
  if (!isSupportAgent(userId)) {
    return {
      userId: null,
      response: Response.json(
        { error: "You are not authorized to manage support tickets." },
        { status: 403 },
      ),
    };
  }
  return { userId, response: null };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await authorizeAgent();
  if (authorization.response) return authorization.response;

  const { id } = await context.params;
  if (!uuidPattern.test(id)) {
    return Response.json({ error: "Invalid ticket ID." }, { status: 400 });
  }

  try {
    const pool = getDatabasePool();
    const ticket = await pool.query(
      `SELECT
         id,
         user_id AS "userId",
         conversation_id AS "conversationId",
         subject,
         request_type AS "requestType",
         order_name AS "orderName",
         status,
         created_at AS "createdAt",
         updated_at AS "updatedAt"
       FROM support_tickets
       WHERE id = $1`,
      [id],
    );
    if (ticket.rowCount === 0) {
      return Response.json({ error: "Ticket not found." }, { status: 404 });
    }

    const [messages, chatMessages] = await Promise.all([
      pool.query(
        `SELECT id, sender_role AS "senderRole",
                sender_user_id AS "senderUserId", content,
                created_at AS "createdAt"
         FROM support_ticket_messages
         WHERE ticket_id = $1
         ORDER BY created_at, id`,
        [id],
      ),
      pool.query(
        `SELECT role, content, created_at AS "createdAt"
         FROM messages
         WHERE conversation_id = $1
         ORDER BY created_at, id`,
        [ticket.rows[0].conversationId],
      ),
    ]);

    return Response.json({
      ticket: ticket.rows[0],
      messages: messages.rows,
      chatMessages: chatMessages.rows,
    });
  } catch (error) {
    console.error(
      "Could not load support ticket details:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "This ticket is temporarily unavailable." },
      { status: 503 },
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await authorizeAgent();
  if (authorization.response) return authorization.response;

  const { id } = await context.params;
  if (!uuidPattern.test(id)) {
    return Response.json({ error: "Invalid ticket ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }
  const status =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>).status
      : null;
  if (!isTicketStatus(status)) {
    return Response.json(
      { error: "Set ticket status to open, in_progress, or resolved." },
      { status: 400 },
    );
  }

  try {
    const pool = getDatabasePool();
    const client = await pool.connect();
    let updatedTicket;
    try {
      await client.query("BEGIN");
      const current = await client.query<{ user_id: string; status: string }>(
        "SELECT user_id, status FROM support_tickets WHERE id = $1 FOR UPDATE",
        [id],
      );
      if (current.rowCount === 0) {
        await client.query("ROLLBACK");
        return Response.json({ error: "Ticket not found." }, { status: 404 });
      }
      const result = await client.query(
        `UPDATE support_tickets
         SET status = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id, status, updated_at AS "updatedAt"`,
        [status, id],
      );
      updatedTicket = result.rows[0];
      if (status === "resolved" && current.rows[0].status !== "resolved") {
        await enqueueTicketEmailNotification(client, id, "ticket_resolved", {
          userId: current.rows[0].user_id,
        });
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await dispatchTicketEmailNotificationsBestEffort(pool);
    return Response.json({ ticket: updatedTicket });
  } catch (error) {
    console.error(
      "Could not update support ticket status:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "The ticket status could not be updated." },
      { status: 503 },
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await authorizeAgent();
  if (authorization.response) return authorization.response;

  const { id } = await context.params;
  if (!uuidPattern.test(id)) {
    return Response.json({ error: "Invalid ticket ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }
  const content =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>).content
      : null;
  if (typeof content !== "string" || !content.trim() || content.length > 4000) {
    return Response.json(
      { error: "Reply with a message of up to 4,000 characters." },
      { status: 400 },
    );
  }

  try {
    const pool = getDatabasePool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const ticket = await client.query<{ status: string; user_id: string }>(
        "SELECT status, user_id FROM support_tickets WHERE id = $1 FOR UPDATE",
        [id],
      );
      if (ticket.rowCount === 0) {
        await client.query("ROLLBACK");
        return Response.json({ error: "Ticket not found." }, { status: 404 });
      }
      if (ticket.rows[0].status === "resolved") {
        await client.query("ROLLBACK");
        return Response.json(
          { error: "Reopen this ticket before replying." },
          { status: 409 },
        );
      }

      await client.query(
        `INSERT INTO support_ticket_messages
           (id, ticket_id, sender_role, sender_user_id, content)
         VALUES ($1, $2, 'agent', $3, $4)`,
        [randomUUID(), id, authorization.userId, content.trim()],
      );
      await client.query(
        `UPDATE support_tickets
         SET status = 'in_progress', updated_at = NOW()
         WHERE id = $1`,
        [id],
      );
      await enqueueTicketEmailNotification(client, id, "agent_reply", {
        userId: ticket.rows[0].user_id,
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await dispatchTicketEmailNotificationsBestEffort(pool);
    return Response.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error(
      "Could not save agent ticket reply:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "The reply could not be saved." },
      { status: 503 },
    );
  }
}
