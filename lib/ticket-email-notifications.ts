import { randomUUID } from "node:crypto";
import { clerkClient } from "@clerk/nextjs/server";
import type { Pool, PoolClient } from "pg";

export type TicketEmailEvent =
  | "new_ticket"
  | "customer_reply"
  | "agent_reply"
  | "ticket_resolved";

type NotificationRecipient =
  | { userId: string; email?: never }
  | { email: string; userId?: never };

type EmailConfiguration = {
  apiKey: string;
  from: string;
  appUrl: URL;
};

type QueuedNotification = {
  id: string;
  ticketId: string;
  eventType: TicketEmailEvent;
  recipientUserId: string | null;
  recipientEmail: string | null;
  attemptCount: number;
  ticketSubject: string;
};

const maximumAttempts = 8;
const notificationBatchSize = 10;

class PermanentDeliveryError extends Error {}
class ProviderConfigurationError extends Error {}

export async function enqueueTicketEmailNotification(
  client: PoolClient,
  ticketId: string,
  event: TicketEmailEvent,
  recipient: NotificationRecipient,
) {
  await client.query(
    `INSERT INTO support_email_notifications
       (id, ticket_id, event_type, recipient_user_id, recipient_email)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      randomUUID(),
      ticketId,
      event,
      "userId" in recipient ? recipient.userId : null,
      "email" in recipient ? recipient.email : null,
    ],
  );
}

export async function enqueueTeamTicketEmailNotification(
  client: PoolClient,
  ticketId: string,
  event: "new_ticket" | "customer_reply",
) {
  const email = process.env.SUPPORT_NOTIFICATION_EMAIL?.trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.warn(
      "Support team email notifications are not queued: configure SUPPORT_NOTIFICATION_EMAIL with a valid address.",
    );
    return false;
  }
  await enqueueTicketEmailNotification(client, ticketId, event, { email });
  return true;
}

function getEmailConfiguration(): EmailConfiguration | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.SUPPORT_EMAIL_FROM?.trim();
  if (!apiKey || !from) return null;
  const fromAddress = from.match(/<([^<>]+)>/)?.[1] ?? from;
  if (
    /[\r\n]/.test(from) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromAddress)
  ) {
    throw new Error(
      "SUPPORT_EMAIL_FROM must be a valid address, optionally formatted as Name <email@domain>.",
    );
  }

  let appUrl: URL;
  try {
    const configuredAppUrl =
      process.env.APP_URL ||
      (process.env.NODE_ENV === "production" ? "" : "http://localhost:3000");
    appUrl = new URL(configuredAppUrl);
  } catch {
    throw new Error("APP_URL must be an absolute HTTP or HTTPS URL.");
  }
  if (
    (appUrl.protocol !== "https:" && appUrl.protocol !== "http:") ||
    appUrl.username ||
    appUrl.password
  ) {
    throw new Error("APP_URL must be an absolute HTTP or HTTPS URL.");
  }

  return { apiKey, from, appUrl };
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function getEmailCopy(event: TicketEmailEvent, ticketSubject: string) {
  const safeSubject = escapeHtml(ticketSubject);
  switch (event) {
    case "new_ticket":
      return {
        subject: "New customer support request",
        path: "/admin/tickets",
        text: `A customer submitted a support request: ${ticketSubject}`,
        html: `<p>A customer submitted a support request: <strong>${safeSubject}</strong></p>`,
      };
    case "customer_reply":
      return {
        subject: "A customer replied to a support request",
        path: "/admin/tickets",
        text: `A customer replied to the support request: ${ticketSubject}`,
        html: `<p>A customer replied to the support request: <strong>${safeSubject}</strong></p>`,
      };
    case "agent_reply":
      return {
        subject: "Our support team replied",
        path: "/support/tickets",
        text: `Our support team replied to your request: ${ticketSubject}`,
        html: `<p>Our support team replied to your request: <strong>${safeSubject}</strong></p>`,
      };
    case "ticket_resolved":
      return {
        subject: "Your support request was resolved",
        path: "/support/tickets",
        text: `Your support request was marked resolved: ${ticketSubject}`,
        html: `<p>Your support request was marked resolved: <strong>${safeSubject}</strong></p>`,
      };
  }
}

async function resolveRecipientEmail(notification: QueuedNotification) {
  if (notification.recipientEmail) return notification.recipientEmail;
  if (!notification.recipientUserId) {
    throw new PermanentDeliveryError("Email notification has no recipient.");
  }

  const client = await clerkClient();
  const user = await client.users.getUser(notification.recipientUserId);
  const verifiedAddress = user.emailAddresses.find(
    (email) => email.verification?.status === "verified",
  )?.emailAddress;
  if (!verifiedAddress) {
    throw new PermanentDeliveryError(
      "No verified email address is available for this customer.",
    );
  }
  return verifiedAddress;
}

async function sendEmail(
  configuration: EmailConfiguration,
  notification: QueuedNotification,
  recipient: string,
) {
  const copy = getEmailCopy(notification.eventType, notification.ticketSubject);
  const ticketUrl = new URL(copy.path, configuration.appUrl);
  ticketUrl.searchParams.set("ticket", notification.ticketId);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${configuration.apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": notification.id,
    },
    body: JSON.stringify({
      from: configuration.from,
      to: [recipient],
      subject: copy.subject,
      text: `${copy.text}\n\nOpen support: ${ticketUrl}`,
      html: `${copy.html}<p><a href="${escapeHtml(ticketUrl.toString())}">Open support</a></p>`,
    }),
  });
  if (!response.ok) {
    const message = `Resend returned HTTP ${response.status}.`;
    if (response.status === 401 || response.status === 403) {
      throw new ProviderConfigurationError(message);
    }
    if (response.status !== 429 && response.status < 500) {
      throw new PermanentDeliveryError(message);
    }
    throw new Error(message);
  }
}

function isRetryable(error: unknown) {
  return !(error instanceof PermanentDeliveryError);
}

export async function dispatchTicketEmailNotifications(
  pool: Pool,
  batchSize = notificationBatchSize,
) {
  const configuration = getEmailConfiguration();
  if (!configuration) {
    console.warn(
      "Ticket email notifications are queued but not sent: configure RESEND_API_KEY and SUPPORT_EMAIL_FROM.",
    );
    return { configured: false, sent: 0, failed: 0 };
  }

  const claimed = await pool.query<QueuedNotification>(
    `WITH queued AS (
       SELECT id
       FROM support_email_notifications
       WHERE status IN ('pending', 'sending')
         AND next_attempt_at <= NOW()
       ORDER BY created_at, id
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     UPDATE support_email_notifications notification
     SET status = 'sending',
         attempt_count = notification.attempt_count + 1,
         next_attempt_at = NOW() + INTERVAL '5 minutes'
     FROM queued, support_tickets ticket
     WHERE notification.id = queued.id
       AND notification.ticket_id = ticket.id
     RETURNING notification.id,
               notification.ticket_id AS "ticketId",
               notification.event_type AS "eventType",
               notification.recipient_user_id AS "recipientUserId",
               notification.recipient_email AS "recipientEmail",
               notification.attempt_count AS "attemptCount",
               ticket.subject AS "ticketSubject"`,
    [batchSize],
  );

  let sent = 0;
  let failed = 0;
  for (const notification of claimed.rows) {
    try {
      const recipient = await resolveRecipientEmail(notification);
      await sendEmail(configuration, notification, recipient);
      await pool.query(
        `UPDATE support_email_notifications
         SET status = 'sent', sent_at = NOW(), last_error = NULL,
             recipient_user_id = NULL, recipient_email = NULL
         WHERE id = $1`,
        [notification.id],
      );
      sent += 1;
    } catch (error) {
      const permanentFailure = !isRetryable(error);
      const exhaustedRetries =
        !(error instanceof ProviderConfigurationError) &&
        notification.attemptCount >= maximumAttempts;
      const status = permanentFailure || exhaustedRetries ? "failed" : "pending";
      const delayMinutes = Math.min(
        1440,
        2 ** Math.min(notification.attemptCount, 10),
      );
      const lastError =
        error instanceof Error ? error.message.slice(0, 500) : "Unknown delivery error.";
      await pool.query(
        `UPDATE support_email_notifications
         SET status = $2,
             next_attempt_at = NOW() + ($3 * INTERVAL '1 minute'),
             last_error = $4
         WHERE id = $1`,
        [notification.id, status, delayMinutes, lastError],
      );
      console.error("Could not send support email notification:", {
        notificationId: notification.id,
        ticketId: notification.ticketId,
        eventType: notification.eventType,
        error: lastError,
      });
      failed += 1;
    }
  }

  return { configured: true, sent, failed };
}

export async function dispatchTicketEmailNotificationsBestEffort(pool: Pool) {
  try {
    return await dispatchTicketEmailNotifications(pool);
  } catch (error) {
    console.error(
      "Support email delivery could not be attempted; queued notifications remain available for retry:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return { configured: true, sent: 0, failed: 0 };
  }
}
