import { randomUUID } from "node:crypto";
import { auth } from "@clerk/nextjs/server";
import { getDatabasePool } from "@/lib/db";
import { parseTicketMessage } from "@/lib/tickets";
import {
  dispatchTicketEmailNotificationsBestEffort,
  enqueueTeamTicketEmailNotification,
} from "@/lib/ticket-email-notifications";

export const runtime = "nodejs";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { userId } = await auth();
  if (!userId) {
    return Response.json({ error: "Sign in to view this ticket." }, { status: 401 });
  }

  const { id } = await context.params;
  if (!uuidPattern.test(id)) {
    return Response.json({ error: "Invalid ticket ID." }, { status: 400 });
  }

  try {
    const pool = getDatabasePool();
    const ticket = await pool.query(
      `SELECT id, subject, request_type AS "requestType",
              order_name AS "orderName", status, created_at AS "createdAt",
              updated_at AS "updatedAt"
       FROM support_tickets
       WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    if (ticket.rowCount === 0) {
      return Response.json({ error: "Ticket not found." }, { status: 404 });
    }

    const messages = await pool.query(
      `SELECT id, sender_role AS "senderRole", content,
              created_at AS "createdAt"
       FROM support_ticket_messages
       WHERE ticket_id = $1
       ORDER BY created_at, id`,
      [id],
    );
    return Response.json({ ticket: ticket.rows[0], messages: messages.rows });
  } catch (error) {
    console.error(
      "Could not load customer support ticket:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "This ticket is temporarily unavailable." },
      { status: 503 },
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { userId } = await auth();
  if (!userId) {
    return Response.json({ error: "Sign in to reply to this ticket." }, { status: 401 });
  }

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
  const message = parseTicketMessage(body);
  if (!message) {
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
      const ticket = await client.query<{ status: string }>(
        `SELECT status FROM support_tickets
         WHERE id = $1 AND user_id = $2
         FOR UPDATE`,
        [id, userId],
      );
      if (ticket.rowCount === 0) {
        await client.query("ROLLBACK");
        return Response.json({ error: "Ticket not found." }, { status: 404 });
      }
      if (ticket.rows[0].status === "resolved") {
        await client.query("ROLLBACK");
        return Response.json(
          { error: "This ticket is resolved. Create a new ticket for more help." },
          { status: 409 },
        );
      }

      await client.query(
        `INSERT INTO support_ticket_messages
           (id, ticket_id, sender_role, sender_user_id, content)
         VALUES ($1, $2, 'customer', $3, $4)`,
        [randomUUID(), id, userId, message.content],
      );
      await client.query(
        "UPDATE support_tickets SET updated_at = NOW() WHERE id = $1",
        [id],
      );
      await enqueueTeamTicketEmailNotification(client, id, "customer_reply");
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
      "Could not save customer ticket reply:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "Your reply could not be saved. Please try again." },
      { status: 503 },
    );
  }
}
