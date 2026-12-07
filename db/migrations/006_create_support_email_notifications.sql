CREATE TABLE support_email_notifications (
  id UUID PRIMARY KEY,
  ticket_id UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL
    CHECK (event_type IN ('new_ticket', 'customer_reply', 'agent_reply', 'ticket_resolved')),
  recipient_user_id TEXT,
  recipient_email TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  CHECK (
    (recipient_user_id IS NOT NULL AND recipient_email IS NULL) OR
    (recipient_user_id IS NULL AND recipient_email IS NOT NULL)
  )
);

CREATE INDEX support_email_notifications_queue_idx
  ON support_email_notifications (status, next_attempt_at, created_at);
