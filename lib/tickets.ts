import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { resolveAccountConversation } from "@/lib/account-conversations";
import { isKnowledgeAdmin } from "@/lib/knowledge";

export type TicketStatus = "open" | "in_progress" | "resolved";

export type TicketMessageInput = {
  content: string;
};

export function isSupportAgent(userId: string) {
  return isKnowledgeAdmin(userId);
}

export function parseTicketSubject(value: unknown) {
  if (typeof value !== "string") return null;
  const subject = value.trim();
  return subject.length > 0 && subject.length <= 160 ? subject : null;
}

export function parseTicketMessage(value: unknown): TicketMessageInput | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const content = (value as Record<string, unknown>).content;
  if (typeof content !== "string") return null;
  const trimmedContent = content.trim();
  if (trimmedContent.length === 0 || trimmedContent.length > 4000) return null;
  return { content: trimmedContent };
}

export function isTicketStatus(value: unknown): value is TicketStatus {
  return (
    value === "open" || value === "in_progress" || value === "resolved"
  );
}

export async function createSupportTicket(
  pool: Pool,
  userId: string,
  subject: string,
  initialMessage: string,
) {
  const client = await pool.connect();
  const ticketId = randomUUID();

  try {
    await client.query("BEGIN");
    const conversationId = await resolveAccountConversation(
      client,
      userId,
      null,
      true,
    );
    if (!conversationId) {
      throw new Error("Could not resolve the customer conversation.");
    }

    await client.query(
      `INSERT INTO support_tickets (id, conversation_id, user_id, subject)
       VALUES ($1, $2, $3, $4)`,
      [ticketId, conversationId, userId, subject],
    );
    await client.query(
      `INSERT INTO support_ticket_messages
         (id, ticket_id, sender_role, sender_user_id, content)
       VALUES ($1, $2, 'customer', $3, $4)`,
      [randomUUID(), ticketId, userId, initialMessage],
    );
    await client.query("COMMIT");
    return ticketId;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listCustomerTickets(pool: Pool, userId: string) {
  const result = await pool.query(
    `SELECT
       t.id,
       t.subject,
       t.status,
       t.created_at AS "createdAt",
       t.updated_at AS "updatedAt",
       latest.content AS "lastMessage"
     FROM support_tickets t
     LEFT JOIN LATERAL (
       SELECT content
       FROM support_ticket_messages
       WHERE ticket_id = t.id
       ORDER BY created_at DESC, id DESC
       LIMIT 1
     ) latest ON TRUE
     WHERE t.user_id = $1
     ORDER BY t.updated_at DESC`,
    [userId],
  );
  return result.rows;
}
