import { timingSafeEqual } from "node:crypto";
import { getDatabasePool } from "@/lib/db";
import { dispatchTicketEmailNotifications } from "@/lib/ticket-email-notifications";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.NOTIFICATION_CRON_SECRET;
  if (!secret) {
    return Response.json(
      { error: "Notification delivery is not configured." },
      { status: 503 },
    );
  }

  const provided = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const providedBytes = Buffer.from(provided);
  const expectedBytes = Buffer.from(expected);
  if (
    providedBytes.length !== expectedBytes.length ||
    !timingSafeEqual(providedBytes, expectedBytes)
  ) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const result = await dispatchTicketEmailNotifications(getDatabasePool());
    if (!result.configured) {
      return Response.json(
        { error: "Configure RESEND_API_KEY and SUPPORT_EMAIL_FROM." },
        { status: 503 },
      );
    }
    return Response.json(result);
  } catch (error) {
    console.error(
      "Could not dispatch queued support email notifications:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return Response.json(
      { error: "Queued notifications could not be processed." },
      { status: 503 },
    );
  }
}
