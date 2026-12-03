ALTER TABLE support_tickets
  ADD COLUMN request_type TEXT NOT NULL DEFAULT 'general'
    CHECK (request_type IN ('general', 'return', 'exchange')),
  ADD COLUMN order_name TEXT
    CHECK (order_name IS NULL OR char_length(order_name) BETWEEN 1 AND 80);

CREATE INDEX support_tickets_request_type_updated_idx
  ON support_tickets (request_type, updated_at DESC);
