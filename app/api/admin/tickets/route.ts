import { auth } from "@clerk/nextjs/server";
import { getDatabasePool } from "@/lib/db";
import { isSupportAgent } from "@/lib/tickets";

export const runtime = "nodejs";

export async function GET() {
  const { userId } = await auth();
  if (!userId) {
    return Response.json({ error: "Sign in to view the support inbox." }, { status: 401 });
  }
  if (!isSupportAgent(userId)) {
    return Response.json(
      { error: "You are not authorized to view the support inbox." },
      { status: 403 },
    );
  }

  try {
    const result = await getDatabasePool().query(
      `SELECT
         t.id,
         t.user_id AS "userId",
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
       ORDER BY
         CASE t.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
         t.updated_at DESC`,
    );
    return Response.json({ tickets: result.rows });
  } catch (error) {
    console.error(
      "Could not load the support inbox:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "The support inbox is temporarily unavailable." },
      { status: 503 },
    );
  }
}
