import { auth } from "@clerk/nextjs/server";
import {
  createSupportTicket,
  listCustomerTickets,
  parseTicketMessage,
  parseTicketSubject,
} from "@/lib/tickets";
import { getDatabasePool } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const { userId } = await auth();
  if (!userId) {
    return Response.json({ error: "Sign in to view your tickets." }, { status: 401 });
  }

  try {
    const tickets = await listCustomerTickets(getDatabasePool(), userId);
    return Response.json({ tickets });
  } catch (error) {
    console.error(
      "Could not load customer support tickets:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "Support tickets are temporarily unavailable." },
      { status: 503 },
    );
  }
}

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) {
    return Response.json({ error: "Sign in to contact support." }, { status: 401 });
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

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json(
      { error: "Provide a subject and message." },
      { status: 400 },
    );
  }
  const fields = body as Record<string, unknown>;
  const subject = parseTicketSubject(fields.subject);
  const message = parseTicketMessage({ content: fields.message });
  if (!subject || !message) {
    return Response.json(
      {
        error:
          "Provide a subject (up to 160 characters) and message (up to 4,000 characters).",
      },
      { status: 400 },
    );
  }

  try {
    const ticketId = await createSupportTicket(
      getDatabasePool(),
      userId,
      subject,
      message.content,
    );
    return Response.json({ ticketId }, { status: 201 });
  } catch (error) {
    console.error(
      "Could not create customer support ticket:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "Your support request could not be saved. Please try again." },
      { status: 503 },
    );
  }
}
