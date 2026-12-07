import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { resolveAccountConversation } from "@/lib/account-conversations";
import { isKnowledgeAdmin } from "@/lib/knowledge";
import { enqueueTeamTicketEmailNotification } from "@/lib/ticket-email-notifications";

export type TicketStatus = "open" | "in_progress" | "resolved";
export type TicketRequestType = "general" | "return" | "exchange";

export type TicketMessageInput = {
  content: string;
};

export type SupportTicketInput = {
  subject: string;
  message: string;
  requestType: TicketRequestType;
  orderName: string | null;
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

export function isTicketRequestType(
  value: unknown,
): value is TicketRequestType {
  return value === "general" || value === "return" || value === "exchange";
}

export function parseOrderName(value: unknown) {
  if (typeof value !== "string") return null;
  const orderName = value.trim().replace(/^#/, "");
  return /^[a-z0-9][a-z0-9-]{0,79}$/i.test(orderName) ? orderName : null;
}

export function parseSupportTicketInput(
  value: unknown,
): SupportTicketInput | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const fields = value as Record<string, unknown>;
  const subject = parseTicketSubject(fields.subject);
  const message = parseTicketMessage({ content: fields.message });
  const requestType =
    fields.requestType === undefined ? "general" : fields.requestType;

  if (!subject || !message || !isTicketRequestType(requestType)) return null;
  if (requestType === "general") {
    if (fields.orderName !== undefined && fields.orderName !== null) return null;
    return {
      subject,
      message: message.content,
      requestType,
      orderName: null,
    };
  }

  const orderName = parseOrderName(fields.orderName);
  if (!orderName) return null;
  return {
    subject,
    message: message.content,
    requestType,
    orderName,
  };
}

export async function createSupportTicket(
  pool: Pool,
  userId: string,
  input: SupportTicketInput,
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
      `INSERT INTO support_tickets
         (id, conversation_id, user_id, subject, request_type, order_name)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        ticketId,
        conversationId,
        userId,
        input.subject,
        input.requestType,
        input.orderName,
      ],
    );
    await client.query(
      `INSERT INTO support_ticket_messages
         (id, ticket_id, sender_role, sender_user_id, content)
       VALUES ($1, $2, 'customer', $3, $4)`,
      [randomUUID(), ticketId, userId, input.message],
    );
    await enqueueTeamTicketEmailNotification(client, ticketId, "new_ticket");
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
       t.request_type AS "requestType",
       t.order_name AS "orderName",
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
